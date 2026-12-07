import MensagemSala from '#models/mensagem_sala'
import Sala, { type EstadoSala } from '#models/sala'
import User from '#models/user'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import { randomInt } from 'node:crypto'
import { DateTime } from 'luxon'

/**
 * Letras e números sem os ambíguos (0/O, 1/I/L), para dar para ditar o código.
 * 6 caracteres -> 31^6 ≈ 887 milhões de combinações.
 */
const ALFABETO = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'
export const TAMANHO_CODIGO = 6
const TENTATIVAS_CODIGO = 5

/** Quantas mensagens a tela carrega ao abrir (as mais recentes). */
export const HISTORICO_CHAT = 50

/** Só o host muda o estado do player. */
export class NaoEhHostError extends Error {
  constructor() {
    super('Só o host comanda o vídeo.')
  }
}

/** Ação de quem não está (mais) na sala: chat, estado, histórico. */
export class NaoParticipanteError extends Error {
  constructor() {
    super('Você não está nesta sala.')
  }
}

/** Sala já encerrada não aceita entrada, comando nem mensagem. */
export class SalaEncerradaError extends Error {
  constructor() {
    super('Esta sessão já foi encerrada.')
  }
}

export type Presente = { id: number; nome: string; foto: string | null; iniciais: string }

export type Sincronia = {
  estado: EstadoSala
  segundo: number
  atualizadoEm: string
  /** Onde o vídeo deveria estar AGORA, calculado no servidor (sem depender do relógio do cliente). */
  posicao: number
  hostId: number
  encerrada: boolean
}

export type ResultadoSaida = { encerrada: boolean; novoHostId: number | null }

/**
 * Regras da watch party (T36). Sem HTTP: o controller chama e faz o broadcast.
 *
 * Estado: o host manda `estado` + `segundo`; o servidor grava `atualizado_em = agora`.
 * Quem entra no meio pede a sincronia e recebe `posicao`:
 *   tocando -> segundo + (agora - atualizado_em);  pausado -> segundo.
 *
 * Toda mudança de host/presença trava a linha da sala (FOR UPDATE): duas pessoas saindo
 * ao mesmo tempo não escolhem hosts diferentes nem deixam a sala sem host.
 */
export default class SalaService {
  /** Cria a sala pausada no 0 com o criador como host e primeiro participante. */
  async criar(videoId: number, hostId: number) {
    for (let tentativa = 1; ; tentativa++) {
      try {
        return await db.transaction(async (trx) => {
          const sala = await Sala.create(
            {
              codigo: gerarCodigo(),
              videoId,
              hostId,
              estado: 'pausado',
              segundo: 0,
              atualizadoEm: DateTime.now(),
            },
            { client: trx }
          )
          await trx.table('sala_participantes').insert({
            sala_id: sala.id,
            user_id: hostId,
            entrou_em: DateTime.now().toJSDate(),
          })
          return sala
        })
      } catch (error) {
        // colisão de código (unique) é raríssima: sorteia outro
        if (ehColisaoDeCodigo(error) && tentativa < TENTATIVAS_CODIGO) continue
        throw error
      }
    }
  }

  /** Busca pelo código, sem diferenciar maiúscula de minúscula. */
  buscar(codigo: string) {
    return Sala.query().where('codigo', codigo.trim().toUpperCase()).first()
  }

  /**
   * Entra na sala. Já presente: nada muda (não duplica, não reseta a ordem).
   * Tinha saído: volta como recém-chegado (entrou_em = agora). Devolve se mudou algo.
   */
  async entrar(sala: Sala, userId: number) {
    return db.transaction(async (trx) => {
      const atual = await this.travar(trx, sala.id)
      if (atual.encerradaEm) throw new SalaEncerradaError()

      const linha = await trx
        .from('sala_participantes')
        .where({ sala_id: sala.id, user_id: userId })
        .first()
      if (linha && linha.saiu_em === null) return false

      const agora = DateTime.now().toJSDate()
      if (linha) {
        await trx
          .from('sala_participantes')
          .where({ sala_id: sala.id, user_id: userId })
          .update({ entrou_em: agora, saiu_em: null })
      } else {
        await trx
          .table('sala_participantes')
          .insert({ sala_id: sala.id, user_id: userId, entrou_em: agora })
      }
      return true
    })
  }

  /**
   * Sai da sala. Se era o host, o comando passa para o presente mais antigo;
   * se não sobrou ninguém, a sala é encerrada (pausada, encerrada_em = agora).
   * Quem não estava presente: não faz nada.
   */
  async sair(sala: Sala, userId: number): Promise<ResultadoSaida> {
    return db.transaction(async (trx) => {
      const atual = await this.travar(trx, sala.id)
      const saiu = await trx
        .from('sala_participantes')
        .where({ sala_id: sala.id, user_id: userId })
        .whereNull('saiu_em')
        .update({ saiu_em: DateTime.now().toJSDate() })

      if (!saiu || atual.encerradaEm) {
        return { encerrada: atual.encerradaEm !== null, novoHostId: null }
      }

      const proximo = await trx
        .from('sala_participantes')
        .where('sala_id', sala.id)
        .whereNull('saiu_em')
        .orderBy('entrou_em', 'asc')
        .orderBy('user_id', 'asc')
        .select('user_id')
        .first()

      if (!proximo) {
        // ninguém sobrou: congela onde estava e encerra
        atual.useTransaction(trx)
        atual.merge({
          segundo: Math.floor(this.posicaoAtual(atual)),
          estado: 'pausado',
          atualizadoEm: DateTime.now(),
          encerradaEm: DateTime.now(),
        })
        await atual.save()
        return { encerrada: true, novoHostId: null }
      }

      if (atual.hostId !== userId) return { encerrada: false, novoHostId: null }

      atual.useTransaction(trx)
      atual.hostId = proximo.user_id
      await atual.save()
      return { encerrada: false, novoHostId: proximo.user_id as number }
    })
  }

  /**
   * Muda o estado do player. Só o host; senão NaoEhHostError e nada é gravado.
   * Também é o heartbeat: o host reenvia a cada 5s e `atualizado_em` acompanha.
   */
  async alterarEstado(sala: Sala, userId: number, estado: EstadoSala, segundo: number) {
    return db.transaction(async (trx) => {
      const atual = await this.travar(trx, sala.id)
      if (atual.encerradaEm) throw new SalaEncerradaError()
      if (atual.hostId !== userId) throw new NaoEhHostError()

      atual.useTransaction(trx)
      atual.merge({
        estado,
        segundo: Math.max(0, Math.round(segundo)),
        atualizadoEm: DateTime.now(),
      })
      await atual.save()
      return atual
    })
  }

  /** Onde o vídeo deveria estar agora (segundos, com fração). */
  posicaoAtual(sala: Sala, agora = DateTime.now()) {
    if (sala.estado !== 'tocando' || sala.encerradaEm) return sala.segundo
    const passou = Math.max(0, agora.diff(sala.atualizadoEm, 'seconds').seconds)
    return sala.segundo + passou
  }

  /** Estado para quem entra no meio / reconectou. */
  sincronia(sala: Sala): Sincronia {
    return {
      estado: sala.estado,
      segundo: sala.segundo,
      atualizadoEm: sala.atualizadoEm.toISO()!,
      posicao: this.posicaoAtual(sala),
      hostId: sala.hostId,
      encerrada: sala.encerradaEm !== null,
    }
  }

  /** Está na sala agora (entrou e não saiu)? */
  async ehParticipante(salaId: number, userId: number) {
    const linha = await db
      .from('sala_participantes')
      .where({ sala_id: salaId, user_id: userId })
      .whereNull('saiu_em')
      .first()
    return !!linha
  }

  /** Presentes, do mais antigo para o mais novo (o primeiro é quem herda o comando). */
  async presentes(salaId: number): Promise<Presente[]> {
    const users = await User.query()
      .select('users.id', 'users.nome', 'users.email', 'users.foto')
      .join('sala_participantes', 'sala_participantes.user_id', 'users.id')
      .where('sala_participantes.sala_id', salaId)
      .whereNull('sala_participantes.saiu_em')
      .orderBy('sala_participantes.entrou_em', 'asc')
      .orderBy('users.id', 'asc')
    return users.map(presente)
  }

  /** Últimas mensagens, em ordem de envio. Só para quem está na sala. */
  async historico(sala: Sala, userId: number) {
    if (!(await this.ehParticipante(sala.id, userId))) throw new NaoParticipanteError()
    const recentes = await MensagemSala.query()
      .where('sala_id', sala.id)
      .preload('user', (q) => q.select('id', 'nome', 'email', 'foto'))
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
      .limit(HISTORICO_CHAT)
    return recentes.reverse()
  }

  /** Grava uma mensagem (texto já validado). Só participante, só com a sala aberta. */
  async enviarMensagem(sala: Sala, userId: number, texto: string) {
    if (sala.encerradaEm) throw new SalaEncerradaError()
    if (!(await this.ehParticipante(sala.id, userId))) throw new NaoParticipanteError()
    const mensagem = await MensagemSala.create({ salaId: sala.id, userId, texto })
    await mensagem.load('user', (q) => q.select('id', 'nome', 'email', 'foto'))
    return mensagem
  }

  /** Trava a linha da sala até o fim da transação e devolve o estado atual dela. */
  private travar(trx: TransactionClientContract, salaId: number) {
    return Sala.query({ client: trx }).where('id', salaId).forUpdate().firstOrFail()
  }
}

/** Formato enviado para a tela e pelo canal (sem e-mail, sem senha). */
export function presente(user: User): Presente {
  return { id: user.id, nome: user.nome ?? '', foto: user.foto ?? null, iniciais: user.initials }
}

/** Mensagem no formato do canal (o cliente monta o HTML com textContent). */
export function mensagemParaCanal(mensagem: MensagemSala) {
  return {
    tipo: 'mensagem' as const,
    id: mensagem.id,
    texto: mensagem.texto,
    criadaEm: mensagem.createdAt.toISO(),
    autor: presente(mensagem.user),
  }
}

function gerarCodigo() {
  let codigo = ''
  for (let i = 0; i < TAMANHO_CODIGO; i++) codigo += ALFABETO[randomInt(ALFABETO.length)]
  return codigo
}

function ehColisaoDeCodigo(error: unknown) {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    error.code === '23505' &&
    'constraint' in error &&
    String(error.constraint).includes('codigo')
  )
}
