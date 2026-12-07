import Sala from '#models/sala'
import Video from '#models/video'
import SalaService, {
  mensagemParaCanal,
  NaoEhHostError,
  NaoParticipanteError,
  SalaEncerradaError,
} from '#services/sala_service'
import { codigoSalaValidator, estadoSalaValidator, mensagemSalaValidator } from '#validators/sala'
import type { HttpContext } from '@adonisjs/core/http'
import transmit from '@adonisjs/transmit/services/main'

/**
 * SalasController: watch party (T36). Regras no SalaService; aqui ficam HTTP e o
 * broadcast pelo transmit (SSE) no canal `sala/:codigo`.
 *
 * Mensagens do canal (campo `tipo`):
 *  - estado:        { estado, segundo, posicao, hostId }  (comando/heartbeat do host)
 *  - mensagem:      { id, texto, criadaEm, autor }
 *  - participantes: { hostId, participantes }             (entrou, saiu, host mudou)
 *  - encerrada:     {}                                     (último saiu)
 */
export default class SalasController {
  private service = new SalaService()

  /** Cria a sala do vídeo :id com o usuário logado como host e leva para ela. */
  async store({ params, response, auth }: HttpContext) {
    const video = await Video.findOrFail(params.id)
    const sala = await this.service.criar(video.id, auth.getUserOrFail().id)
    return response.redirect().toRoute('salas.show', { codigo: sala.codigo })
  }

  /**
   * Tela da sala. Código inexistente -> 404. Encerrada -> aviso + link (200).
   * Quem não está na sala vê só o convite para entrar: nada de chat nem presentes.
   */
  async show({ params, view, auth }: HttpContext) {
    const sala = await this.salaOu404(params.codigo)
    await sala.load('video', (q) => q.preload('canal'))
    const user = auth.getUserOrFail()

    if (sala.encerrada) return view.render('pages/salas/show', { sala, encerrada: true })

    const participante = await this.service.ehParticipante(sala.id, user.id)
    if (!participante) {
      return view.render('pages/salas/show', { sala, encerrada: false, participante })
    }

    const presentes = await this.service.presentes(sala.id)
    const mensagens = await this.service.historico(sala, user.id)
    return view.render('pages/salas/show', {
      sala,
      encerrada: false,
      participante,
      souHost: sala.hostId === user.id,
      presentes,
      mensagens,
      // vai num data-* (escapado pelo Edge); o JS lê com JSON.parse
      sincroniaJson: JSON.stringify(this.service.sincronia(sala)),
    })
  }

  /** Entra (ou volta) na sala. Encerrada -> volta para a tela, que mostra o aviso. */
  async entrar({ params, response, auth }: HttpContext) {
    const sala = await this.salaOu404(params.codigo)
    await this.entrarSeAberta(sala, auth.getUserOrFail().id)
    return response.redirect().toRoute('salas.show', { codigo: sala.codigo })
  }

  /** Campo "colar código" do detalhe do vídeo: valida, entra e redireciona. */
  async entrarPorCodigo({ request, response, auth, session }: HttpContext) {
    const { codigo } = await request.validateUsing(codigoSalaValidator)
    const sala = await this.service.buscar(codigo)
    if (!sala) {
      session.flashAll()
      session.flash('inputErrorsBag', { codigo: ['Nenhuma sala com esse código'] })
      return response.redirect().back()
    }
    await this.entrarSeAberta(sala, auth.getUserOrFail().id)
    return response.redirect().toRoute('salas.show', { codigo: sala.codigo })
  }

  /** Sai da sala; se era o host, o comando passa adiante (ou a sala encerra). */
  async sair({ params, response, auth, session }: HttpContext) {
    const sala = await this.salaOu404(params.codigo)
    const resultado = await this.service.sair(sala, auth.getUserOrFail().id)

    if (resultado.encerrada) {
      transmit.broadcast(sala.canal, { tipo: 'encerrada' })
    } else {
      await this.avisarPresentes(sala)
    }

    session.flash('success', 'Você saiu da sessão.')
    // DELETE chega com ?_method=DELETE: withQs(false) não leva isso no redirect
    return response.redirect().withQs(false).toRoute('videos.show', { id: sala.videoId })
  }

  /** Comando do host (play/pause/seek) e heartbeat. Outro usuário -> 403, nada muda. */
  async estado({ params, request, response, auth }: HttpContext) {
    const sala = await this.salaOu404(params.codigo)
    const { estado, segundo } = await request.validateUsing(estadoSalaValidator)

    try {
      const atual = await this.service.alterarEstado(sala, auth.getUserOrFail().id, estado, segundo)
      const sincronia = this.service.sincronia(atual)
      transmit.broadcast(sala.canal, { tipo: 'estado', ...sincronia })
      return sincronia
    } catch (error) {
      if (error instanceof NaoEhHostError) return response.forbidden({ erro: error.message })
      if (error instanceof SalaEncerradaError)
        return response.status(410).send({ erro: error.message })
      throw error
    }
  }

  /** Onde o vídeo deveria estar agora (para quem entra no meio ou reconectou). */
  async sincronizar({ params, response, auth }: HttpContext) {
    const sala = await this.salaOu404(params.codigo)
    if (!(await this.service.ehParticipante(sala.id, auth.getUserOrFail().id)) && !sala.encerrada) {
      return response.forbidden({ erro: new NaoParticipanteError().message })
    }
    return this.service.sincronia(sala)
  }

  /**
   * Mensagem no chat. Com JS chega como JSON (fetch) e volta JSON; sem JS, o form
   * normal redireciona de volta para a sala. A view escapa o texto ({{ }}) e o JS usa
   * textContent: HTML digitado aparece como texto.
   */
  async mensagem({ params, request, response, auth, session }: HttpContext) {
    const sala = await this.salaOu404(params.codigo)
    const { texto } = await request.validateUsing(mensagemSalaValidator)

    try {
      const mensagem = await this.service.enviarMensagem(sala, auth.getUserOrFail().id, texto)
      const payload = mensagemParaCanal(mensagem)
      transmit.broadcast(sala.canal, payload)
      if (request.accepts(['html', 'json']) === 'json') return response.created(payload)
      return response.redirect().toRoute('salas.show', { codigo: sala.codigo })
    } catch (error) {
      if (error instanceof NaoParticipanteError) return response.forbidden({ erro: error.message })
      if (error instanceof SalaEncerradaError) {
        if (request.accepts(['html', 'json']) === 'json') {
          return response.status(410).send({ erro: error.message })
        }
        session.flash('error', error.message)
        return response.redirect().toRoute('salas.show', { codigo: sala.codigo })
      }
      throw error
    }
  }

  /** Entra e avisa a sala. Encerrada: não entra; a tela da sala mostra o aviso. */
  private async entrarSeAberta(sala: Sala, userId: number) {
    try {
      const entrou = await this.service.entrar(sala, userId)
      if (entrou) await this.avisarPresentes(sala)
    } catch (error) {
      if (!(error instanceof SalaEncerradaError)) throw error
    }
  }

  /** Manda a lista atualizada de presentes (e quem é o host agora) para a sala. */
  private async avisarPresentes(sala: Sala) {
    await sala.refresh()
    transmit.broadcast(sala.canal, {
      tipo: 'participantes',
      hostId: sala.hostId,
      participantes: await this.service.presentes(sala.id),
    })
  }

  /** Código que não existe -> 404 (o router já barra formato inválido). */
  private salaOu404(codigo: string) {
    return Sala.query().where('codigo', String(codigo).toUpperCase()).firstOrFail()
  }
}
