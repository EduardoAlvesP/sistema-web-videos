import Registro from '#models/registro'
import Review from '#models/review'
import User from '#models/user'
import Video from '#models/video'
import PerfilModulosService, {
  MAX_MODULOS,
  MODULOS,
  tiposDisponiveis,
  type ErroModulo,
} from '#services/perfil_modulos_service'
import SeguidorService from '#services/seguidor_service'
import { perfilValidator } from '#validators/perfil'
import { perfilModulosValidator } from '#validators/perfil_modulos'
import { inject } from '@adonisjs/core'
import type { HttpContext } from '@adonisjs/core/http'
import db from '@adonisjs/lucid/services/db'

/** Erros do service -> inputErrorsBag: modulos.<posição>.<campo>, ou `modulos` (lista toda). */
function errosParaBag(erros: ErroModulo[]) {
  const bag: Record<string, string[]> = {}
  for (const erro of erros) {
    const chave = erro.posicao === null ? 'modulos' : `modulos.${erro.posicao}.${erro.campo}`
    ;(bag[chave] ??= []).push(erro.mensagem)
  }
  return bag
}

/**
 * PerfisController: ver e editar o perfil (T14) e os módulos do perfil (perfil modular).
 * As regras dos módulos ficam no PerfilModulosService.
 */
@inject()
export default class PerfisController {
  constructor(protected modulos: PerfilModulosService) {}

  /**
   * Perfil público. Inexistente -> 404. Uma consulta por bloco: vitrine,
   * assistidos recentes, reviews recentes e os números da ficha.
   */
  async show({ params, view, auth }: HttpContext) {
    const perfil = await User.findOrFail(params.id)

    // Vitrine: até 5 fitas, na ordem da prateleira
    const favoritos = await perfil
      .related('favoritos')
      .query()
      .preload('canal')
      .orderBy('favoritos.posicao', 'asc')
      .limit(5)

    // Nota mais recente do dono para cada fita (DISTINCT ON: uma linha por vídeo)
    const notasDasFitas = new Map<number, number>()
    if (favoritos.length) {
      const notas = await db
        .from('registros')
        .distinctOn('video_id')
        .select('video_id', 'nota')
        .where('user_id', perfil.id)
        .whereIn(
          'video_id',
          favoritos.map((v) => v.id)
        )
        .whereNotNull('nota')
        .orderBy('video_id')
        .orderBy('data_assistido', 'desc')
        .orderBy('id', 'desc')
      notas.forEach((n) => notasDasFitas.set(n.video_id, n.nota))
    }

    const assistidos = await Registro.query()
      .where('user_id', perfil.id)
      .preload('video', (q) => q.preload('canal'))
      .orderBy('data_assistido', 'desc')
      .orderBy('id', 'desc')
      .limit(6)

    const reviews = await Review.query()
      .whereHas('registro', (q) => q.where('user_id', perfil.id))
      .preload('registro', (q) => q.preload('video'))
      .orderBy('created_at', 'desc')
      .orderBy('id', 'desc')
      .limit(4)

    // Números da ficha numa consulta só; a média é calculada no banco
    const {
      rows: [n],
    } = await db.rawQuery(
      `select
        (select count(*) from videos where publicado_por = :id) as publicados,
        (select count(*) from reviews r join registros g on g.id = r.registro_id
          where g.user_id = :id) as reviews,
        (select count(*) from registros where user_id = :id) as assistidos,
        (select avg(nota) from registros where user_id = :id and nota is not null) as media,
        (select count(*) from seguidores where seguido_id = :id) as seguidores,
        (select count(*) from seguidores where seguidor_id = :id) as seguindo`,
      { id: perfil.id }
    )
    const contagens = {
      publicados: Number(n.publicados),
      reviews: Number(n.reviews),
      assistidos: Number(n.assistidos),
      seguidores: Number(n.seguidores),
      seguindo: Number(n.seguindo),
      media: n.media === null ? null : Number(n.media),
    }

    // T15: no perfil de outra pessoa, se eu sigo, se ela me segue e se somos amigos
    const euId = auth.getUserOrFail().id
    const ehMeu = perfil.id === euId
    const relacao = ehMeu ? null : await new SeguidorService().relacao(euId, perfil.id)

    // Perfil modular: módulos na ordem da config (ou o padrão), com os dados de cada um
    const modulos = await this.modulos.carregar(perfil, this.modulos.configDoUsuario(perfil))

    return view.render('pages/perfis/show', {
      perfil,
      favoritos,
      notasDasFitas,
      assistidos,
      reviews,
      contagens,
      ehMeu,
      relacao,
      modulos,
    })
  }

  /**
   * Formulário do próprio perfil + vitrine. Pode favoritar o que assistiu ou
   * publicou (e o que já está na vitrine, mesmo que tenha vindo pelo vídeo).
   */
  async edit({ view, auth }: HttpContext) {
    const user = auth.getUserOrFail()
    const vitrine = await user.related('favoritos').query().orderBy('favoritos.posicao', 'asc')

    const favoritaveis = await Video.query()
      .where('publicado_por', user.id)
      .orWhereIn('id', db.from('registros').select('video_id').where('user_id', user.id))
      .orWhereIn('id', db.from('favoritos').select('video_id').where('user_id', user.id))
      .orderBy('titulo', 'asc')
      .orderBy('id', 'asc')

    return view.render('pages/perfis/edit', {
      user,
      vitrine: vitrine.map((v) => v.id),
      favoritaveis,
    })
  }

  /**
   * Salva nome, bio e foto do usuário logado (a rota não recebe id: só o próprio).
   */
  async update({ request, response, auth, session }: HttpContext) {
    const user = auth.getUserOrFail()
    const { nome, bio, foto } = await request.validateUsing(perfilValidator)

    user.merge({ nome, bio: bio ?? null, foto: foto ?? null })
    await user.save()

    session.flash('success', 'Perfil atualizado.')
    return response.redirect().withQs(false).toRoute('perfis.show', { id: user.id })
  }

  /**
   * Tela "Editar módulos" do usuário logado. Voltando com erro, as linhas saem do que foi
   * enviado (valores preservados); senão, da config salva (ou do padrão).
   */
  async modulosEdit({ view, auth, session }: HttpContext) {
    const user = auth.getUserOrFail()
    const bag: Record<string, string[]> = session.flashMessages.get('inputErrorsBag', {})
    const voltouComErro = Object.keys(bag).some((c) => c === 'modulos' || c.startsWith('modulos.'))

    const linhas = voltouComErro
      ? this.modulos.linhasDoFormulario(session.flashMessages.get('modulos'))
      : this.modulos.configDoUsuario(user).map(({ tipo, ...valores }, indice) => ({
          tipo,
          valores,
          indice,
        }))

    return view.render('pages/perfis/modulos', {
      user,
      linhas,
      erros: bag,
      definicoes: MODULOS,
      tipos: tiposDisponiveis(),
      maximo: MAX_MODULOS,
      personalizado: user.perfilConfig !== null,
      // select do modo manual do review_destaque: 1 consulta, sempre (o módulo pode ser
      // adicionado na própria tela)
      reviews: await this.modulos.reviewsParaEscolha(user.id),
    })
  }

  /** Salva a lista de módulos do usuário logado (a rota não recebe id). PRG. */
  async modulosUpdate({ request, response, auth, session }: HttpContext) {
    const user = auth.getUserOrFail()
    const { modulos } = await request.validateUsing(perfilModulosValidator)
    const resultado = await this.modulos.normalizarDoUsuario(user.id, modulos ?? [])

    if (!resultado.ok) {
      session.flashAll()
      session.flash('inputErrorsBag', errosParaBag(resultado.erros))
      session.flash('error', 'Confira os módulos marcados.')
      return response.redirect().withQs(false).toRoute('perfis.modulos.edit')
    }

    // Lista vazia = sem escolha: o perfil volta ao padrão (NULL)
    user.perfilConfig = resultado.modulos.length ? this.modulos.paraSalvar(resultado.modulos) : null
    await user.save()

    session.flash(
      'success',
      resultado.modulos.length
        ? 'Módulos do perfil salvos.'
        : 'Nenhum módulo escolhido: o perfil volta a mostrar o padrão.'
    )
    return response.redirect().withQs(false).toRoute('perfis.show', { id: user.id })
  }

  /** "Restaurar padrão": apaga a config (NULL). */
  async modulosReset({ response, auth, session }: HttpContext) {
    const user = auth.getUserOrFail()
    user.perfilConfig = null
    await user.save()

    session.flash('success', 'Módulos restaurados para o padrão.')
    return response.redirect().withQs(false).toRoute('perfis.show', { id: user.id })
  }
}
