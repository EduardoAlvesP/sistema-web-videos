/*
|--------------------------------------------------------------------------
| Routes file
|--------------------------------------------------------------------------
|
| The routes file is used for defining the HTTP routes.
|
*/

import { middleware } from '#start/kernel'
import { throttleAuth, throttleChatSala } from '#start/limiter'
import { controllers } from '#generated/controllers'
import router from '@adonisjs/core/services/router'

router.on('/').render('pages/home').as('home')

// Compartilhamento: pública (o robô do WhatsApp não tem sessão). Só dados públicos do vídeo;
// quem está logado é redirecionado para o detalhe dentro do controller.
router
  .get('v/:id', [controllers.Compartilhar, 'video'])
  .where('id', router.matchers.number())
  .as('compartilhar.video')

router
  .group(() => {
    router.get('signup', [controllers.NewAccount, 'create'])
    router.post('signup', [controllers.NewAccount, 'store']).use(throttleAuth)

    router.get('login', [controllers.Session, 'create'])
    router.post('login', [controllers.Session, 'store']).use(throttleAuth)
  })
  .use(middleware.guest())

router
  .group(() => {
    // nome 'dashboard' mantido: é o destino pós-login/cadastro
    router
      .get('dashboard', ({ auth, response }) =>
        response.redirect().toRoute('perfis.show', { id: auth.getUserOrFail().id })
      )
      .as('dashboard')
    router.delete('logout', [controllers.Session, 'destroy'])

    router.get('feed', [controllers.Feed, 'index']).as('feed.index')

    router.get('videos', [controllers.Videos, 'index']).as('videos.index')
    router.get('videos/novo', [controllers.Videos, 'create']).as('videos.create')
    router.post('videos', [controllers.Videos, 'store']).as('videos.store')
    router
      .get('videos/:id', [controllers.Videos, 'show'])
      .where('id', router.matchers.number())
      .as('videos.show')
    // T27: tags do vídeo (PUT via method spoofing) e páginas de tag
    router
      .put('videos/:id/tags', [controllers.Videos, 'tags'])
      .where('id', router.matchers.number())
      .as('videos.tags')
    router.get('tags', [controllers.Tags, 'index']).as('tags.index')
    router.get('tags/:slug', [controllers.Tags, 'show']).as('tags.show')
    router
      .delete('videos/:id', [controllers.Videos, 'destroy'])
      .where('id', router.matchers.number())
      .as('videos.destroy')

    router
      .post('videos/:id/registros', [controllers.Registros, 'store'])
      .where('id', router.matchers.number())
      .as('registros.store')
    router
      .delete('registros/:id/excluir', [controllers.Registros, 'destroy'])
      .where('id', router.matchers.number())
      .as('registros.destroy')

    router.get('lista', [controllers.Watchlist, 'index']).as('watchlist.index')
    router
      .post('videos/:id/lista', [controllers.Watchlist, 'store'])
      .where('id', router.matchers.number())
      .as('watchlist.store')
    router
      .delete('videos/:id/lista/remover', [controllers.Watchlist, 'destroy'])
      .where('id', router.matchers.number())
      .as('watchlist.destroy')

    router
      .get('u/:id', [controllers.Perfis, 'show'])
      .where('id', router.matchers.number())
      .as('perfis.show')
    router
      .post('u/:id/seguir', [controllers.Seguidores, 'store'])
      .where('id', router.matchers.number())
      .as('seguidores.store')
    router
      .delete('u/:id/seguir', [controllers.Seguidores, 'destroy'])
      .where('id', router.matchers.number())
      .as('seguidores.destroy')
    router
      .get('u/:id/seguidores', [controllers.Seguidores, 'index'])
      .where('id', router.matchers.number())
      .as('seguidores.index')
    router
      .get('u/:id/seguindo', [controllers.Seguidores, 'seguindo'])
      .where('id', router.matchers.number())
      .as('seguidores.seguindo')
    router.get('perfil/editar', [controllers.Perfis, 'edit']).as('perfis.edit')
    // PUT via method spoofing (mesmo padrão das exclusões com DELETE)
    router.put('perfil', [controllers.Perfis, 'update']).as('perfis.update')
    // Perfil modular: só o próprio usuário (sem :id); PUT/DELETE por method spoofing
    router.get('perfil/modulos', [controllers.Perfis, 'modulosEdit']).as('perfis.modulos.edit')
    router.put('perfil/modulos', [controllers.Perfis, 'modulosUpdate']).as('perfis.modulos.update')
    router.delete('perfil/modulos', [controllers.Perfis, 'modulosReset']).as('perfis.modulos.reset')

    router
      .post('videos/:id/favorito', [controllers.Favoritos, 'toggle'])
      .where('id', router.matchers.number())
      .as('favoritos.toggle')
    router.put('perfil/favoritos', [controllers.Favoritos, 'sync']).as('favoritos.sync')

    router
      .get('registros/:id/review', [controllers.Reviews, 'edit'])
      .where('id', router.matchers.number())
      .as('reviews.edit')
    router
      .post('registros/:id/review', [controllers.Reviews, 'store'])
      .where('id', router.matchers.number())
      .as('reviews.store')
    router
      .delete('reviews/:id/excluir', [controllers.Reviews, 'destroy'])
      .where('id', router.matchers.number())
      .as('reviews.destroy')

    // T18/T28: curtir e comentar reviews (PRG de volta para #review-<id>)
    router
      .post('reviews/:id/curtir', [controllers.Curtidas, 'store'])
      .where('id', router.matchers.number())
      .as('reviews.curtir')
    router
      .delete('reviews/:id/curtir', [controllers.Curtidas, 'destroy'])
      .where('id', router.matchers.number())
      .as('reviews.descurtir')
    router
      .post('reviews/:id/comentarios', [controllers.Comentarios, 'store'])
      .where('id', router.matchers.number())
      .as('comentarios.store')
    router
      .delete('comentarios/:id', [controllers.Comentarios, 'destroy'])
      .where('id', router.matchers.number())
      .as('comentarios.destroy')

    // T36: watch party. Formato do código conferido aqui; código que não existe -> 404.
    const codigo = { match: /^[A-Za-z0-9]{6}$/ }
    router
      .post('videos/:id/sala', [controllers.Salas, 'store'])
      .where('id', router.matchers.number())
      .as('salas.store')
    // campo "colar código" do detalhe do vídeo (o código vem no corpo, não na URL)
    router.post('sala/entrar', [controllers.Salas, 'entrarPorCodigo']).as('salas.entrarPorCodigo')
    router.get('sala/:codigo', [controllers.Salas, 'show']).where('codigo', codigo).as('salas.show')
    router
      .post('sala/:codigo/entrar', [controllers.Salas, 'entrar'])
      .where('codigo', codigo)
      .as('salas.entrar')
    router
      .delete('sala/:codigo/sair', [controllers.Salas, 'sair'])
      .where('codigo', codigo)
      .as('salas.sair')
    router
      .post('sala/:codigo/estado', [controllers.Salas, 'estado'])
      .where('codigo', codigo)
      .as('salas.estado')
    router
      .get('sala/:codigo/estado', [controllers.Salas, 'sincronizar'])
      .where('codigo', codigo)
      .as('salas.sincronizar')
    router
      .post('sala/:codigo/mensagem', [controllers.Salas, 'mensagem'])
      .where('codigo', codigo)
      .use(throttleChatSala)
      .as('salas.mensagem')
  })
  .use(middleware.auth())

router
  .group(() => {
    router.get('videos', [controllers.admin.Videos, 'index']).as('admin.videos.index')
    router.get('usuarios', [controllers.admin.Users, 'index']).as('admin.users.index')
  })
  .prefix('admin')
  .use([middleware.auth(), middleware.admin()])
