/*
|--------------------------------------------------------------------------
| Routes file
|--------------------------------------------------------------------------
|
| The routes file is used for defining the HTTP routes.
|
*/

import { middleware } from '#start/kernel'
import { throttleAuth } from '#start/limiter'
import { controllers } from '#generated/controllers'
import router from '@adonisjs/core/services/router'

router.on('/').render('pages/home').as('home')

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
    router.on('/dashboard').render('pages/dashboard').as('dashboard')
    router.delete('logout', [controllers.Session, 'destroy'])

    router.get('videos', [controllers.Videos, 'index']).as('videos.index')
    router.get('videos/novo', [controllers.Videos, 'create']).as('videos.create')
    router.post('videos', [controllers.Videos, 'store']).as('videos.store')
    router
      .get('videos/:id', [controllers.Videos, 'show'])
      .where('id', router.matchers.number())
      .as('videos.show')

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
  })
  .use(middleware.auth())

router
  .group(() => {
    router.get('videos', [controllers.admin.Videos, 'index']).as('admin.videos.index')
    router.get('usuarios', [controllers.admin.Users, 'index']).as('admin.users.index')
  })
  .prefix('admin')
  .use([middleware.auth(), middleware.admin()])
