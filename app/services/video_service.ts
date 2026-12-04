import Canal from '#models/canal'
import Video from '#models/video'
import type User from '#models/user'
import type YoutubeClient from '#services/youtube_client'
import db from '@adonisjs/lucid/services/db'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'

export type ResultadoEnvio = { video: Video; jaExistia: boolean }

/**
 * Regra de "Enviar vídeo" (T09), fora do controller para dar para testar
 * sem HTTP. Não duplica vídeo (youtube_id é único) e reaproveita o canal.
 */
export async function enviarVideo(
  youtube: YoutubeClient,
  youtubeId: string,
  user: User
): Promise<ResultadoEnvio> {
  const existente = await Video.findBy('youtubeId', youtubeId)
  if (existente) return { video: existente, jaExistia: true }

  const dados = await youtube.buscarMetadados(youtubeId)

  const canal = await Canal.firstOrCreate(
    { youtubeId: dados.canal.youtubeId },
    { nome: dados.canal.nome }
  )

  const video = await Video.create({
    youtubeId: dados.youtubeId,
    titulo: dados.titulo,
    thumbnail: dados.thumbnail,
    canalId: canal.id,
    publicadoPor: user.id,
    // duracao_segundos e categoria_youtube: o oEmbed não traz (T24)
  })

  return { video, jaExistia: false }
}

export type MotivoBloqueio = {
  codigo: 'sem_permissao' | 'atividade_de_outros'
  mensagem: string
}

/**
 * Remover vídeo (T34): quem pode?
 * - admin: sempre;
 * - quem publicou: só enquanto ninguém MAIS registrou o vídeo;
 * - qualquer outro usuário: não.
 * Por quê: o vídeo é uma entrada do acervo, não conteúdo pessoal de quem enviou.
 * Apagar levaria junto (ON DELETE CASCADE) registros e reviews de outras pessoas.
 * Basta olhar registros: toda review pertence a um registro.
 *
 * Devolve null quando pode, ou o motivo (para a view explicar e o controller
 * decidir o status). Em transação, passe o client para a checagem ver o mesmo estado.
 */
export async function podeRemover(
  video: Video,
  user: User,
  client?: TransactionClientContract
): Promise<MotivoBloqueio | null> {
  if (user.papel === 'admin') return null

  if (video.publicadoPor !== user.id) {
    return {
      codigo: 'sem_permissao',
      mensagem: 'Só quem enviou o vídeo ou um admin pode removê-lo.',
    }
  }

  const deOutros = await (client ?? db)
    .from('registros')
    .where('video_id', video.id)
    .whereNot('user_id', user.id)
    .select('id')
    .first()
  if (deOutros) {
    return {
      codigo: 'atividade_de_outros',
      mensagem:
        'Outras pessoas já registraram este vídeo, então ele não pode mais ser removido por você.',
    }
  }
  return null
}

/** Quanto some junto com o vídeo: para a confirmação mostrar antes de apagar. */
export async function contarAtividade(videoId: number) {
  const {
    rows: [n],
  } = await db.rawQuery(
    `select
      (select count(*) from registros where video_id = :id) as registros,
      (select count(*) from reviews r join registros g on g.id = r.registro_id
        where g.video_id = :id) as reviews`,
    { id: videoId }
  )
  return { registros: Number(n.registros), reviews: Number(n.reviews) }
}
