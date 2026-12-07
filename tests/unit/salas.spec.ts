import Sala from '#models/sala'
import User from '#models/user'
import Video from '#models/video'
import SalaService, {
  NaoEhHostError,
  NaoParticipanteError,
  SalaEncerradaError,
  TAMANHO_CODIGO,
} from '#services/sala_service'
import { test } from '@japa/runner'
import testUtils from '@adonisjs/core/services/test_utils'
import db from '@adonisjs/lucid/services/db'
import { DateTime, Settings } from 'luxon'

const service = new SalaService()

/** Relógio congelado (DateTime.now() do Luxon). Cada teste que usa restaura no fim. */
function congelar(iso: string) {
  const instante = DateTime.fromISO(iso, { zone: 'utc' }).toMillis()
  Settings.now = () => instante
}
const tempoReal = Settings.now

async function cenario() {
  const criar = (nome: string, i: number) =>
    User.create({ nome, email: `sala${i}@teste.com`, password: 'senha12345' })
  const ana = await criar('Ana Host', 0)
  const bia = await criar('Bia Lima', 1)
  const caio = await criar('Caio Reis', 2)
  const video = await Video.create({
    youtubeId: 'salasalasal',
    titulo: 'Vídeo da Sala',
    publicadoPor: ana.id,
  })
  return { ana, bia, caio, video }
}

async function presentesIds(salaId: number) {
  const presentes = await service.presentes(salaId)
  return presentes.map((p) => p.id)
}

test.group('Watch party (T36): serviço', (group) => {
  group.each.setup(() => testUtils.db().withGlobalTransaction())
  group.each.teardown(() => {
    Settings.now = tempoReal
  })

  test('criar gera código curto e maiúsculo, único, e põe o criador como host e participante', async ({
    assert,
  }) => {
    const { ana, video } = await cenario()
    const sala = await service.criar(video.id, ana.id)
    const outra = await service.criar(video.id, ana.id)

    assert.match(sala.codigo, new RegExp(`^[A-Z0-9]{${TAMANHO_CODIGO}}$`))
    assert.notEqual(sala.codigo, outra.codigo)
    assert.equal(sala.hostId, ana.id)
    assert.equal(sala.estado, 'pausado')
    assert.equal(sala.segundo, 0)
    assert.deepEqual(await presentesIds(sala.id), [ana.id])
  })

  test('buscar ignora maiúscula/minúscula; código inexistente -> null', async ({ assert }) => {
    const { ana, video } = await cenario()
    const sala = await service.criar(video.id, ana.id)
    const achada = await service.buscar(sala.codigo.toLowerCase())
    assert.equal(achada?.id, sala.id)
    assert.isNull(await service.buscar('ZZZZZZ'))
  })

  test('entrar adiciona participante; entrar de novo não duplica', async ({ assert }) => {
    const { ana, bia, video } = await cenario()
    const sala = await service.criar(video.id, ana.id)

    assert.isTrue(await service.entrar(sala, bia.id))
    assert.isFalse(await service.entrar(sala, bia.id))

    const linhas = await db.from('sala_participantes').where('sala_id', sala.id)
    assert.lengthOf(linhas, 2)
    assert.deepEqual(await presentesIds(sala.id), [ana.id, bia.id])
  })

  test('só o host muda o estado; outro usuário -> erro e nada muda', async ({ assert }) => {
    const { ana, bia, video } = await cenario()
    const sala = await service.criar(video.id, ana.id)
    await service.entrar(sala, bia.id)

    await assert.rejects(() => service.alterarEstado(sala, bia.id, 'tocando', 90), NaoEhHostError)
    await sala.refresh()
    assert.equal(sala.estado, 'pausado')
    assert.equal(sala.segundo, 0)

    await service.alterarEstado(sala, ana.id, 'tocando', 90.4)
    await sala.refresh()
    assert.equal(sala.estado, 'tocando')
    assert.equal(sala.segundo, 90)
  })

  test('posição: tocando soma o tempo desde o último comando; pausado fica parado', async ({
    assert,
  }) => {
    const { ana, video } = await cenario()
    const sala = await service.criar(video.id, ana.id)

    congelar('2026-12-07T20:00:00.000Z')
    await service.alterarEstado(sala, ana.id, 'tocando', 100)
    congelar('2026-12-07T20:00:12.500Z')
    await sala.refresh()
    assert.equal(service.sincronia(sala).posicao, 112.5)

    await service.alterarEstado(sala, ana.id, 'pausado', 112)
    congelar('2026-12-07T20:05:00.000Z')
    await sala.refresh()
    assert.equal(service.sincronia(sala).posicao, 112)
  })

  test('host saindo passa o comando para o participante mais antigo ainda presente', async ({
    assert,
  }) => {
    const { ana, bia, caio, video } = await cenario()
    congelar('2026-12-07T20:00:00.000Z')
    const sala = await service.criar(video.id, ana.id)
    congelar('2026-12-07T20:01:00.000Z')
    await service.entrar(sala, bia.id)
    congelar('2026-12-07T20:02:00.000Z')
    await service.entrar(sala, caio.id)

    // não-host saindo não mexe no comando
    congelar('2026-12-07T20:03:00.000Z')
    assert.deepEqual(await service.sair(sala, caio.id), { encerrada: false, novoHostId: null })
    await sala.refresh()
    assert.equal(sala.hostId, ana.id)

    // Caio volta: agora é o mais novo, a Bia continua a mais antiga depois da Ana
    congelar('2026-12-07T20:04:00.000Z')
    await service.entrar(sala, caio.id)
    assert.deepEqual(await service.sair(sala, ana.id), { encerrada: false, novoHostId: bia.id })
    await sala.refresh()
    assert.equal(sala.hostId, bia.id)
    assert.isNull(sala.encerradaEm)
    assert.deepEqual(await presentesIds(sala.id), [bia.id, caio.id])
  })

  test('o último a sair encerra a sala (pausada, encerrada_em preenchido)', async ({ assert }) => {
    const { ana, bia, video } = await cenario()
    const sala = await service.criar(video.id, ana.id)
    await service.entrar(sala, bia.id)
    await service.alterarEstado(sala, ana.id, 'tocando', 30)

    await service.sair(sala, ana.id)
    assert.deepEqual(await service.sair(sala, bia.id), { encerrada: true, novoHostId: null })
    await sala.refresh()
    assert.isNotNull(sala.encerradaEm)
    assert.equal(sala.estado, 'pausado')

    await assert.rejects(() => service.entrar(sala, bia.id), SalaEncerradaError)
    await assert.rejects(
      () => service.alterarEstado(sala, bia.id, 'tocando', 0),
      SalaEncerradaError
    )
  })

  test('histórico e mensagens só para quem está na sala', async ({ assert }) => {
    const { ana, bia, video } = await cenario()
    const sala = await service.criar(video.id, ana.id)
    await service.enviarMensagem(sala, ana.id, 'oi, sala')

    await assert.rejects(() => service.historico(sala, bia.id), NaoParticipanteError)
    await assert.rejects(() => service.enviarMensagem(sala, bia.id, 'posso?'), NaoParticipanteError)

    await service.entrar(sala, bia.id)
    const historico = await service.historico(sala, bia.id)
    assert.deepEqual(
      historico.map((m) => [m.texto, m.user.nome]),
      [['oi, sala', 'Ana Host']]
    )
  })

  test('apagar o vídeo apaga as salas, participantes e mensagens (cascade)', async ({ assert }) => {
    const { ana, video } = await cenario()
    const sala = await service.criar(video.id, ana.id)
    await service.enviarMensagem(sala, ana.id, 'tchau')
    await video.delete()

    assert.isNull(await Sala.find(sala.id))
    assert.lengthOf(await db.from('sala_participantes').where('sala_id', sala.id), 0)
    assert.lengthOf(await db.from('mensagens_sala').where('sala_id', sala.id), 0)
  })
})
