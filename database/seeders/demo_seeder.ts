import { BaseSeeder } from '@adonisjs/lucid/seeders'
import { DateTime } from 'luxon'
import Canal from '#models/canal'
import Registro from '#models/registro'
import Review from '#models/review'
import User from '#models/user'
import Video from '#models/video'
import FavoritoService from '#services/favorito_service'
import SeguidorService from '#services/seguidor_service'
import TagService from '#services/tag_service'
import InteracaoReviewService from '#services/interacao_review_service'
import Comentario from '#models/comentario'
import { SENHA_PADRAO } from '#database/factories/user_factory'
import PerfilModulosService from '#services/perfil_modulos_service'

/**
 * Base de demonstração (T35): 5 contas, 4 canais, 10 vídeos REAIS do YouTube
 * (player e capa funcionam), ~20 registros com um rewatch, 8 reviews,
 * watchlist, a vitrine completa do admin, follows (com dois pares de amigos) e
 * 8 tags espalhadas pelos vídeos (T27), curtidas e 6 comentários nas reviews (T18/T28).
 * Uso: `node ace db:seed`.
 *
 * T19 (feed): vídeos, registros e reviews nascem com created_at espalhados nos
 * últimos ~40 dias (vídeo de manhã, registro à noite), para o feed intercalar os
 * dois tipos. Base criada antes disso guarda as datas antigas (o seeder não mexe
 * no que já existe): para ver o feed espalhado, `node ace migration:fresh --seed`.
 *
 * Perfil modular: admin e Ana ganham um histórico de ~1 ano (registros em dias espalhados
 * de 45 a 364 dias atrás, com sequências de dias seguidos e vídeos reassistidos), para a
 * grade de atividade, os gráficos e as estatísticas não nascerem vazios. A Ana tem uma
 * config de módulos salva (ordem diferente do padrão, com os dois gráficos, e a review em
 * destaque escolhida à mão: modo manual).
 *
 * NÃO roda em produção: `environment` abaixo limita a development e testing
 * (o Lucid pula o seeder em qualquer outro NODE_ENV). Os testes não chamam
 * db:seed, então a contagem de usuários do teste do admin não muda.
 *
 * Idempotente: rodar de novo não duplica. Contas, canais e vídeos usam
 * firstOrCreate pela chave natural (email, youtube_id); registros completam
 * só o que falta por (usuário, vídeo); review usa o registro_id; watchlist
 * usa sync sem detach; a vitrine é substituída pela mesma lista; follow
 * repetido é ignorado.
 */
export default class DemoSeeder extends BaseSeeder {
  static environment = ['development', 'testing']

  async run() {
    const contas = {
      admin: await this.conta('admin@videoboxd.test', {
        nome: 'Admin Videoboxd',
        papel: 'admin',
        bio: 'Cuida do acervo. Gosta de documentário e de vídeo de matemática.',
        foto: 'https://i.pravatar.cc/300?img=12',
      }),
      ana: await this.conta('ana@videoboxd.test', {
        nome: 'Ana Souza',
        bio: 'Assisto tudo de ciência no 1,5×. Nota 5 é rara.',
        foto: 'https://i.pravatar.cc/300?img=47',
      }),
      bruno: await this.conta('bruno@videoboxd.test', {
        nome: 'Bruno Lima',
        bio: 'Dev front-end. Vídeo de 100 segundos é meu café da manhã.',
      }),
      carla: await this.conta('carla@videoboxd.test', { nome: 'Carla Mendes' }),
      // T17: conta nova, que ainda não segue ninguém (aba "De quem eu sigo" vazia)
      davi: await this.conta('davi@videoboxd.test', { nome: 'Davi Rocha' }),
    }

    // Canais e vídeos reais, conferidos no oEmbed do YouTube. [id, título, quem arquivou, dias atrás].
    // duracao_segundos fica vazio: o oEmbed não informa (mesmo caminho do "Enviar vídeo").
    const acervo = [
      {
        canal: { youtubeId: '@kurzgesagt', nome: 'Kurzgesagt – In a Nutshell' },
        categoria: 'Educação',
        videos: [
          ['h6fcK_fRYaI', 'The Egg - A Short Story', 'admin', 41],
          ['MBRqu0YOH14', 'Optimistic Nihilism', 'ana', 19],
        ],
      },
      {
        canal: { youtubeId: '@veritasium', nome: 'Veritasium' },
        categoria: 'Educação',
        videos: [
          ['pTn6Ewhb27k', 'Why No One Has Measured The Speed Of Light', 'ana', 16],
          [
            'iSNsgj1OCLA',
            'The Riddle That Seems Impossible Even If You Know The Answer',
            'admin',
            9,
          ],
          ['97t7Xj_iBv0', 'Why Machines That Bend Are Better', 'carla', 12],
        ],
      },
      {
        canal: { youtubeId: '@3blue1brown', nome: '3Blue1Brown' },
        categoria: 'Educação',
        videos: [
          ['aircAruvnKk', 'But what is a neural network? | Deep learning chapter 1', 'bruno', 14],
          ['fNk_zzaMoSs', 'Vectors | Chapter 1, Essence of linear algebra', 'admin', 8],
          ['WUvTyaaNkzM', 'The essence of calculus', 'carla', 10],
        ],
      },
      {
        canal: { youtubeId: '@Fireship', nome: 'Fireship' },
        categoria: 'Ciência e tecnologia',
        videos: [
          ['DHjqpvDnNGE', 'JavaScript in 100 Seconds', 'bruno', 31],
          ['zQnBQ4tB3ZA', 'TypeScript in 100 Seconds', 'bruno', 29],
        ],
      },
    ] as const

    const v: Record<string, Video> = {}
    for (const item of acervo) {
      const canal = await Canal.firstOrCreate({ youtubeId: item.canal.youtubeId }, item.canal)
      for (const [youtubeId, titulo, quem, diasAtras] of item.videos) {
        v[youtubeId] = await Video.firstOrCreate(
          { youtubeId },
          {
            titulo,
            canalId: canal.id,
            publicadoPor: contas[quem].id,
            categoriaYoutube: item.categoria,
            thumbnail: `https://i.ytimg.com/vi/${youtubeId}/hqdefault.jpg`,
            // T19: arquivado de manhã; os registros do mesmo dia caem à noite (feed intercalado)
            createdAt: this.momento(diasAtras, 9),
          }
        )
      }
    }

    // [quem, vídeo, dias atrás, nota, review?] — 20 registros.
    // The Egg: admin assistiu 2× (carimbo "ASSISTIDO 2×") e tem review de admin, Ana e Bruno.
    type Linha = [keyof typeof contas, string, number, number | null, string?]
    const registros: Linha[] = [
      ['admin', 'h6fcK_fRYaI', 40, 4],
      [
        'admin',
        'h6fcK_fRYaI',
        3,
        5,
        'Na segunda vez pegou diferente. Melhor curta animado do canal.',
      ],
      [
        'admin',
        'aircAruvnKk',
        12,
        5,
        'A melhor introdução a redes neurais que existe, e é de graça.',
      ],
      ['admin', 'iSNsgj1OCLA', 9, 4],
      ['admin', 'DHjqpvDnNGE', 6, null],
      ['ana', 'h6fcK_fRYaI', 20, 5, 'Chorei no final. Vou indicar para a turma inteira.'],
      ['ana', 'MBRqu0YOH14', 18, 4],
      ['ana', 'pTn6Ewhb27k', 15, 5, 'Nunca mais vou pensar em velocidade da luz do mesmo jeito.'],
      ['ana', 'fNk_zzaMoSs', 8, 3],
      ['ana', 'WUvTyaaNkzM', 2, null],
      ['bruno', 'h6fcK_fRYaI', 25, 2, 'Bonito, mas achei a ideia previsível. Esperava mais.'],
      ['bruno', 'DHjqpvDnNGE', 30, 5],
      ['bruno', 'zQnBQ4tB3ZA', 29, 4, 'Cem segundos bem gastos. Serviu de revisão antes da aula.'],
      ['bruno', 'aircAruvnKk', 14, 5],
      ['bruno', '97t7Xj_iBv0', 4, null],
      ['carla', '97t7Xj_iBv0', 11, 4, 'Mecanismos flexíveis: não sabia que isso tinha nome.'],
      ['carla', 'WUvTyaaNkzM', 10, 5],
      ['carla', 'iSNsgj1OCLA', 7, 3, 'O enigma é ótimo, mas a explicação podia ser mais curta.'],
      ['carla', 'MBRqu0YOH14', 5, null],
      ['carla', 'pTn6Ewhb27k', 1, 4],
      // perfil modular: admin com registros ontem e hoje (sequência atual)
      ['admin', 'fNk_zzaMoSs', 2, 4],
      ['admin', 'MBRqu0YOH14', 1, null],
      ['admin', 'WUvTyaaNkzM', 0, 5],
    ]
    await this.registrar(contas, v, registros)

    // Watchlist: só vídeos que a pessoa ainda não assistiu
    await contas.admin.related('watchlist').sync([v['pTn6Ewhb27k'].id, v['97t7Xj_iBv0'].id], false)
    await contas.ana.related('watchlist').sync([v['aircAruvnKk'].id, v['zQnBQ4tB3ZA'].id], false)
    await contas.carla.related('watchlist').sync([v['DHjqpvDnNGE'].id], false)

    // Vitrine completa (5) do admin, na ordem da prateleira
    await new FavoritoService().substituir(
      contas.admin.id,
      ['h6fcK_fRYaI', 'aircAruvnKk', 'iSNsgj1OCLA', 'fNk_zzaMoSs', 'DHjqpvDnNGE'].map(
        (id) => v[id].id
      )
    )

    // Follows (T15). Mútuos = "Amigos": admin <-> Ana e Ana <-> Carla.
    // Bruno segue admin e Ana sem ser seguido de volta; admin não segue Bruno nem Carla.
    // Davi não segue ninguém (T17).
    const seguidores = new SeguidorService()
    const follows: Array<[keyof typeof contas, keyof typeof contas]> = [
      ['admin', 'ana'],
      ['ana', 'admin'],
      ['ana', 'carla'],
      ['carla', 'ana'],
      ['bruno', 'admin'],
      ['bruno', 'ana'],
      ['carla', 'bruno'],
    ]
    for (const [quem, segue] of follows) {
      await seguidores.seguir(contas[quem].id, contas[segue].id)
    }

    // Tags (T27): 8 tags espalhadas pelo acervo. substituir() troca a lista inteira
    // pela mesma, então rodar de novo não duplica nada.
    const tags: Record<string, string> = {
      'h6fcK_fRYaI': 'animação, filosofia',
      'MBRqu0YOH14': 'animação, filosofia, ciência',
      'pTn6Ewhb27k': 'física, ciência',
      'iSNsgj1OCLA': 'matemática, ciência',
      '97t7Xj_iBv0': 'física, engenharia, ciência',
      'aircAruvnKk': 'matemática, inteligência artificial, programação',
      'fNk_zzaMoSs': 'matemática',
      'WUvTyaaNkzM': 'matemática',
      'DHjqpvDnNGE': 'programação',
      'zQnBQ4tB3ZA': 'programação',
    }
    const tagService = new TagService()
    for (const [youtubeId, lista] of Object.entries(tags)) {
      await tagService.substituir(v[youtubeId], lista)
    }

    // Curtidas e comentários (T18/T28). Curtir repetido é ignorado; comentário só entra
    // se o mesmo texto ainda não existe naquela review (rodar de novo não duplica).
    const reviews = await Review.query().preload('registro')
    const reviewDe = (quem: keyof typeof contas, youtubeId: string) =>
      reviews.find(
        (r) => r.registro.userId === contas[quem].id && r.registro.videoId === v[youtubeId].id
      )!
    const interacoes = new InteracaoReviewService()
    const curtidas: Array<[keyof typeof contas, keyof typeof contas, string]> = [
      ['ana', 'admin', 'h6fcK_fRYaI'],
      ['bruno', 'admin', 'h6fcK_fRYaI'],
      ['carla', 'admin', 'h6fcK_fRYaI'],
      ['admin', 'ana', 'h6fcK_fRYaI'],
      ['carla', 'ana', 'pTn6Ewhb27k'],
      ['ana', 'bruno', 'zQnBQ4tB3ZA'],
      ['admin', 'carla', '97t7Xj_iBv0'],
      ['ana', 'admin', 'aircAruvnKk'],
    ]
    for (const [quem, autor, video] of curtidas) {
      await interacoes.curtir(contas[quem], reviewDe(autor, video).id)
    }
    const comentarios: Array<[keyof typeof contas, keyof typeof contas, string, string]> = [
      ['ana', 'admin', 'h6fcK_fRYaI', 'Concordo, a segunda vez é outra experiência.'],
      ['admin', 'admin', 'h6fcK_fRYaI', 'Valeu, Ana! Vale ver de novo com legenda.'],
      ['bruno', 'ana', 'h6fcK_fRYaI', 'Chorou mesmo? Achei bonito, mas previsível.'],
      ['ana', 'bruno', 'h6fcK_fRYaI', 'Previsível só depois que você sabe o final.'],
      ['carla', 'ana', 'pTn6Ewhb27k', 'Esse vídeo mudou minha aula de física.'],
      ['admin', 'carla', 'iSNsgj1OCLA', 'Mais curta, mas perderia a graça do enigma.'],
    ]
    for (const [quem, autor, video, texto] of comentarios) {
      const review = reviewDe(autor, video)
      const existe = await Comentario.query()
        .where({ review_id: review.id, user_id: contas[quem].id, texto })
        .first()
      if (!existe) await interacoes.comentar(contas[quem], review.id, texto)
    }

    // Perfil modular: histórico de ~1 ano e a config de módulos da Ana
    const acervoIds = Object.values(v).map((video) => video.id)
    await this.historico(contas.admin, acervoIds, 7, [60, 61, 62, 63, 64, 65, 66])
    await this.historico(contas.ana, acervoIds, 13, [100, 101, 102, 103, 104, 200, 201, 202])
    if (!contas.ana.perfilConfig) {
      const modulos = new PerfilModulosService()
      contas.ana.perfilConfig = modulos.paraSalvar([
        { tipo: 'grafico_videos' },
        { tipo: 'estatisticas' },
        {
          tipo: 'citacao',
          texto: 'O universo não é obrigado a fazer sentido para você.',
          fonte: 'Neil deGrasse Tyson',
        },
        // modo manual: a review da Ana sobre a velocidade da luz (id resolvido aqui)
        {
          tipo: 'review_destaque',
          criterio: 'manual',
          reviewId: reviewDe('ana', 'pTn6Ewhb27k').id,
        },
        { tipo: 'grafico_nota' },
        { tipo: 'atividade' },
        { tipo: 'mais_visto' },
      ])
      await contas.ana.save()
    }

    this.resumo(Object.values(contas))
  }

  /**
   * Histórico do perfil modular: registros em dias de 45 a 364 dias atrás, sorteados com
   * semente fixa (a base sai igual em toda máquina), mais os dias de `seguidos` (sequência).
   * Só entra se a pessoa ainda não tem nenhum registro com mais de 44 dias: rodar de novo
   * não duplica.
   */
  private async historico(user: User, videoIds: number[], semente: number, seguidos: number[]) {
    const limite = DateTime.now().minus({ days: 44 }).toISODate()!
    const antigo = await Registro.query()
      .where('user_id', user.id)
      .where('data_assistido', '<', limite)
      .first()
    if (antigo) return

    // gerador congruencial simples: mesmo resultado a cada execução
    let estado = semente
    const sortear = () => {
      estado = (estado * 1103515245 + 12345) % 2147483648
      return estado / 2147483648
    }

    const linhas: Array<Partial<Registro>> = []
    for (let dias = 45; dias <= 364; dias++) {
      const r = sortear()
      const quantos = seguidos.includes(dias) ? 1 : r < 0.05 ? 3 : r < 0.12 ? 2 : r < 0.3 ? 1 : 0
      for (let i = 0; i < quantos; i++) {
        const sorteioNota = sortear()
        linhas.push({
          userId: user.id,
          // poucos vídeos para muitos dias: os reassistidos aparecem sozinhos
          videoId: videoIds[Math.floor(sortear() * videoIds.length)],
          nota: sorteioNota < 0.15 ? null : 1 + Math.min(4, Math.floor(sorteioNota * 5.4)),
          dataAssistido: DateTime.now().minus({ days: dias }).startOf('day'),
          createdAt: this.momento(dias, 19 + i),
        })
      }
    }
    await Registro.createMany(linhas)
  }

  /** Conta pela chave natural (email); se já existe, não mexe. */
  private conta(email: string, dados: Partial<Pick<User, 'nome' | 'papel' | 'bio' | 'foto'>>) {
    return User.firstOrCreate(
      { email },
      { papel: 'usuario', bio: null, foto: null, ...dados, password: SENHA_PADRAO }
    )
  }

  /**
   * Registros não têm chave natural (rewatch é permitido). Por (usuário, vídeo),
   * cria só os que faltam e casa a review com o registro na mesma ordem (por data).
   */
  private async registrar(
    contas: Record<string, User>,
    v: Record<string, Video>,
    linhas: Array<[string, string, number, number | null, string?]>
  ) {
    const grupos = new Map<string, typeof linhas>()
    for (const linha of linhas) {
      const chave = `${linha[0]}|${linha[1]}`
      grupos.set(chave, [...(grupos.get(chave) ?? []), linha])
    }

    for (const grupo of grupos.values()) {
      grupo.sort((a, b) => b[2] - a[2]) // mais antigo primeiro
      const userId = contas[grupo[0][0]].id
      const videoId = v[grupo[0][1]].id

      const existentes = await Registro.query()
        .where({ userId, videoId })
        .orderBy('data_assistido', 'asc')
        .orderBy('id', 'asc')
      for (const [, , diasAtras, nota] of grupo.slice(existentes.length)) {
        existentes.push(
          await Registro.create({
            userId,
            videoId,
            nota,
            dataAssistido: DateTime.now().minus({ days: diasAtras }).startOf('day'),
            // T19: created_at espalhado (é a data que o feed usa), à noite do dia assistido
            createdAt: this.momento(diasAtras, 19 + (userId % 4)),
          })
        )
      }

      for (const [i, linha] of grupo.entries()) {
        const texto = linha[4]
        if (texto) {
          await Review.firstOrCreate(
            { registroId: existentes[i].id },
            { texto, createdAt: existentes[i].createdAt.plus({ minutes: 20 }) }
          )
        }
      }
    }
  }

  /** `dias` atrás, na hora `hora` (minutos variam para não empatar). */
  private momento(dias: number, hora: number) {
    return DateTime.now()
      .minus({ days: dias })
      .set({ hour: hora, minute: (dias * 7) % 60, second: 0, millisecond: 0 })
  }

  private resumo(contas: User[]) {
    console.log('\nBase de demonstração pronta. Senha de todas as contas: ' + SENHA_PADRAO)
    for (const c of contas)
      console.log(`  ${c.papel === 'admin' ? 'admin  ' : 'usuário'}  ${c.email}`)
    console.log('')
  }
}
