import User from '#models/user'
import SeguidorService, { SeguirASiMesmoError } from '#services/seguidor_service'
import type { HttpContext } from '@adonisjs/core/http'

const POR_PAGINA = 20

/**
 * Destino aceito no campo "voltar": as listas de seguidores/seguindo e o feed (sugestões
 * do estado vazio, T19). Nada de URL externa.
 */
const VOLTAR_PERMITIDO = /^(\/u\/\d+\/(seguidores|seguindo)(\?page=\d+)?|\/feed)$/

/**
 * SeguidoresController: seguir, deixar de seguir e as listas (T15).
 */
export default class SeguidoresController {
  private service = new SeguidorService()

  /**
   * Segue o usuário :id. Inexistente -> 404; a si mesmo -> 422.
   * Já seguia: conta como sucesso. Volta ao perfil (ou à lista, se veio dela).
   */
  async store({ params, request, response, auth, session }: HttpContext) {
    const alvo = await User.findOrFail(params.id)
    try {
      await this.service.seguir(auth.getUserOrFail().id, alvo.id)
    } catch (error) {
      if (error instanceof SeguirASiMesmoError) {
        return response.unprocessableEntity(error.message)
      }
      throw error
    }

    session.flash('success', `Agora você segue ${alvo.nome}.`)
    return this.voltar(request.input('voltar'), response, alvo.id)
  }

  /** Deixa de seguir :id. Se não seguia, também é sucesso. */
  async destroy({ params, request, response, auth, session }: HttpContext) {
    const alvo = await User.findOrFail(params.id)
    await this.service.deixarDeSeguir(auth.getUserOrFail().id, alvo.id)

    session.flash('success', `Você deixou de seguir ${alvo.nome}.`)
    return this.voltar(request.input('voltar'), response, alvo.id)
  }

  /** Quem segue :id, mais recentes primeiro. */
  async index(ctx: HttpContext) {
    return this.lista(ctx, 'seguidores')
  }

  /** Quem :id segue, mais recentes primeiro. */
  async seguindo(ctx: HttpContext) {
    return this.lista(ctx, 'seguindo')
  }

  /**
   * As duas listas usam a mesma view; muda só a relação e o título.
   * Colunas explícitas: nunca carrega a senha.
   */
  private async lista(
    { params, request, view, auth }: HttpContext,
    tipo: 'seguidores' | 'seguindo'
  ) {
    const perfil = await User.findOrFail(params.id)
    const page = Number(request.input('page', 1)) || 1

    const pessoas = await perfil
      .related(tipo)
      .query()
      .select('users.id', 'users.nome', 'users.email', 'users.foto', 'users.bio')
      .orderBy('seguidores.created_at', 'desc')
      .orderBy('users.id', 'asc')
      .paginate(page, POR_PAGINA)
    pessoas.baseUrl(`/u/${perfil.id}/${tipo}`)

    const eu = auth.getUserOrFail()
    const sigo = await this.service.quaisSigo(
      eu.id,
      pessoas.all().map((p) => p.id)
    )

    return view.render('pages/seguidores/index', {
      perfil,
      tipo,
      pessoas,
      sigo,
      euId: eu.id,
      voltar: `/u/${perfil.id}/${tipo}${page > 1 ? `?page=${page}` : ''}`,
    })
  }

  /** DELETE chega com ?_method=DELETE: withQs(false) para não levar isso no redirect. */
  private voltar(destino: unknown, response: HttpContext['response'], perfilId: number) {
    if (typeof destino === 'string' && VOLTAR_PERMITIDO.test(destino)) {
      return response.redirect().withQs(false).toPath(destino)
    }
    return response.redirect().withQs(false).toRoute('perfis.show', { id: perfilId })
  }
}
