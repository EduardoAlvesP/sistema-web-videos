import '@adonisjs/core/types/http'

type ParamValue = string | number | bigint | boolean

export type ScannedRoutes = {
  ALL: {
    'home': { paramsTuple?: []; params?: {} }
    'compartilhar.video': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'new_account.create': { paramsTuple?: []; params?: {} }
    'new_account.store': { paramsTuple?: []; params?: {} }
    'session.create': { paramsTuple?: []; params?: {} }
    'session.store': { paramsTuple?: []; params?: {} }
    'dashboard': { paramsTuple?: []; params?: {} }
    'session.destroy': { paramsTuple?: []; params?: {} }
    'feed.index': { paramsTuple?: []; params?: {} }
    'videos.index': { paramsTuple?: []; params?: {} }
    'videos.create': { paramsTuple?: []; params?: {} }
    'videos.store': { paramsTuple?: []; params?: {} }
    'videos.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'videos.tags': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'tags.index': { paramsTuple?: []; params?: {} }
    'tags.show': { paramsTuple: [ParamValue]; params: {'slug': ParamValue} }
    'videos.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'registros.store': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'registros.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'watchlist.index': { paramsTuple?: []; params?: {} }
    'watchlist.store': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'watchlist.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'perfis.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'seguidores.store': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'seguidores.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'seguidores.index': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'seguidores.seguindo': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'perfis.edit': { paramsTuple?: []; params?: {} }
    'perfis.update': { paramsTuple?: []; params?: {} }
    'perfis.modulos.edit': { paramsTuple?: []; params?: {} }
    'perfis.modulos.update': { paramsTuple?: []; params?: {} }
    'perfis.modulos.reset': { paramsTuple?: []; params?: {} }
    'favoritos.toggle': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'favoritos.sync': { paramsTuple?: []; params?: {} }
    'reviews.edit': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'reviews.store': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'reviews.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'reviews.curtir': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'reviews.descurtir': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'comentarios.store': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'comentarios.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'salas.store': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'salas.entrarPorCodigo': { paramsTuple?: []; params?: {} }
    'salas.show': { paramsTuple: [ParamValue]; params: {'codigo': ParamValue} }
    'salas.entrar': { paramsTuple: [ParamValue]; params: {'codigo': ParamValue} }
    'salas.sair': { paramsTuple: [ParamValue]; params: {'codigo': ParamValue} }
    'salas.estado': { paramsTuple: [ParamValue]; params: {'codigo': ParamValue} }
    'salas.sincronizar': { paramsTuple: [ParamValue]; params: {'codigo': ParamValue} }
    'salas.mensagem': { paramsTuple: [ParamValue]; params: {'codigo': ParamValue} }
    'admin.videos.index': { paramsTuple?: []; params?: {} }
    'admin.users.index': { paramsTuple?: []; params?: {} }
    'event_stream': { paramsTuple?: []; params?: {} }
    'subscribe': { paramsTuple?: []; params?: {} }
    'unsubscribe': { paramsTuple?: []; params?: {} }
  }
  GET: {
    'home': { paramsTuple?: []; params?: {} }
    'compartilhar.video': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'new_account.create': { paramsTuple?: []; params?: {} }
    'session.create': { paramsTuple?: []; params?: {} }
    'dashboard': { paramsTuple?: []; params?: {} }
    'feed.index': { paramsTuple?: []; params?: {} }
    'videos.index': { paramsTuple?: []; params?: {} }
    'videos.create': { paramsTuple?: []; params?: {} }
    'videos.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'tags.index': { paramsTuple?: []; params?: {} }
    'tags.show': { paramsTuple: [ParamValue]; params: {'slug': ParamValue} }
    'watchlist.index': { paramsTuple?: []; params?: {} }
    'perfis.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'seguidores.index': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'seguidores.seguindo': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'perfis.edit': { paramsTuple?: []; params?: {} }
    'perfis.modulos.edit': { paramsTuple?: []; params?: {} }
    'reviews.edit': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'salas.show': { paramsTuple: [ParamValue]; params: {'codigo': ParamValue} }
    'salas.sincronizar': { paramsTuple: [ParamValue]; params: {'codigo': ParamValue} }
    'admin.videos.index': { paramsTuple?: []; params?: {} }
    'admin.users.index': { paramsTuple?: []; params?: {} }
    'event_stream': { paramsTuple?: []; params?: {} }
  }
  HEAD: {
    'home': { paramsTuple?: []; params?: {} }
    'compartilhar.video': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'new_account.create': { paramsTuple?: []; params?: {} }
    'session.create': { paramsTuple?: []; params?: {} }
    'dashboard': { paramsTuple?: []; params?: {} }
    'feed.index': { paramsTuple?: []; params?: {} }
    'videos.index': { paramsTuple?: []; params?: {} }
    'videos.create': { paramsTuple?: []; params?: {} }
    'videos.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'tags.index': { paramsTuple?: []; params?: {} }
    'tags.show': { paramsTuple: [ParamValue]; params: {'slug': ParamValue} }
    'watchlist.index': { paramsTuple?: []; params?: {} }
    'perfis.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'seguidores.index': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'seguidores.seguindo': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'perfis.edit': { paramsTuple?: []; params?: {} }
    'perfis.modulos.edit': { paramsTuple?: []; params?: {} }
    'reviews.edit': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'salas.show': { paramsTuple: [ParamValue]; params: {'codigo': ParamValue} }
    'salas.sincronizar': { paramsTuple: [ParamValue]; params: {'codigo': ParamValue} }
    'admin.videos.index': { paramsTuple?: []; params?: {} }
    'admin.users.index': { paramsTuple?: []; params?: {} }
    'event_stream': { paramsTuple?: []; params?: {} }
  }
  POST: {
    'new_account.store': { paramsTuple?: []; params?: {} }
    'session.store': { paramsTuple?: []; params?: {} }
    'videos.store': { paramsTuple?: []; params?: {} }
    'registros.store': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'watchlist.store': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'seguidores.store': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'favoritos.toggle': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'reviews.store': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'reviews.curtir': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'comentarios.store': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'salas.store': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'salas.entrarPorCodigo': { paramsTuple?: []; params?: {} }
    'salas.entrar': { paramsTuple: [ParamValue]; params: {'codigo': ParamValue} }
    'salas.estado': { paramsTuple: [ParamValue]; params: {'codigo': ParamValue} }
    'salas.mensagem': { paramsTuple: [ParamValue]; params: {'codigo': ParamValue} }
    'subscribe': { paramsTuple?: []; params?: {} }
    'unsubscribe': { paramsTuple?: []; params?: {} }
  }
  DELETE: {
    'session.destroy': { paramsTuple?: []; params?: {} }
    'videos.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'registros.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'watchlist.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'seguidores.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'perfis.modulos.reset': { paramsTuple?: []; params?: {} }
    'reviews.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'reviews.descurtir': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'comentarios.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'salas.sair': { paramsTuple: [ParamValue]; params: {'codigo': ParamValue} }
  }
  PUT: {
    'videos.tags': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'perfis.update': { paramsTuple?: []; params?: {} }
    'perfis.modulos.update': { paramsTuple?: []; params?: {} }
    'favoritos.sync': { paramsTuple?: []; params?: {} }
  }
}
declare module '@adonisjs/core/types/http' {
  export interface RoutesList extends ScannedRoutes {}
}