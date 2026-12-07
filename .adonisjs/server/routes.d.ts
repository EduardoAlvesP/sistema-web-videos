import '@adonisjs/core/types/http'

type ParamValue = string | number | bigint | boolean

export type ScannedRoutes = {
  ALL: {
    'home': { paramsTuple?: []; params?: {} }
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
    'favoritos.toggle': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'favoritos.sync': { paramsTuple?: []; params?: {} }
    'reviews.edit': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'reviews.store': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'reviews.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'admin.videos.index': { paramsTuple?: []; params?: {} }
    'admin.users.index': { paramsTuple?: []; params?: {} }
  }
  GET: {
    'home': { paramsTuple?: []; params?: {} }
    'new_account.create': { paramsTuple?: []; params?: {} }
    'session.create': { paramsTuple?: []; params?: {} }
    'dashboard': { paramsTuple?: []; params?: {} }
    'feed.index': { paramsTuple?: []; params?: {} }
    'videos.index': { paramsTuple?: []; params?: {} }
    'videos.create': { paramsTuple?: []; params?: {} }
    'videos.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'watchlist.index': { paramsTuple?: []; params?: {} }
    'perfis.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'seguidores.index': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'seguidores.seguindo': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'perfis.edit': { paramsTuple?: []; params?: {} }
    'reviews.edit': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'admin.videos.index': { paramsTuple?: []; params?: {} }
    'admin.users.index': { paramsTuple?: []; params?: {} }
  }
  HEAD: {
    'home': { paramsTuple?: []; params?: {} }
    'new_account.create': { paramsTuple?: []; params?: {} }
    'session.create': { paramsTuple?: []; params?: {} }
    'dashboard': { paramsTuple?: []; params?: {} }
    'feed.index': { paramsTuple?: []; params?: {} }
    'videos.index': { paramsTuple?: []; params?: {} }
    'videos.create': { paramsTuple?: []; params?: {} }
    'videos.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'watchlist.index': { paramsTuple?: []; params?: {} }
    'perfis.show': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'seguidores.index': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'seguidores.seguindo': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'perfis.edit': { paramsTuple?: []; params?: {} }
    'reviews.edit': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'admin.videos.index': { paramsTuple?: []; params?: {} }
    'admin.users.index': { paramsTuple?: []; params?: {} }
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
  }
  DELETE: {
    'session.destroy': { paramsTuple?: []; params?: {} }
    'videos.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'registros.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'watchlist.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'seguidores.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
    'reviews.destroy': { paramsTuple: [ParamValue]; params: {'id': ParamValue} }
  }
  PUT: {
    'perfis.update': { paramsTuple?: []; params?: {} }
    'favoritos.sync': { paramsTuple?: []; params?: {} }
  }
}
declare module '@adonisjs/core/types/http' {
  export interface RoutesList extends ScannedRoutes {}
}