/**
 * Nome em português das categorias do YouTube (perfil modular, módulo estatísticas).
 *
 * `videos.categoria_youtube` hoje guarda TEXTO: o oEmbed não traz categoria e o seed grava o
 * nome ("Educação"). Se a T24 passar a gravar o id numérico da API (videoCategoryId), este
 * mapa traduz as categorias comuns; id fora do mapa vira "Outras". Texto passa como está;
 * vazio/null = "Sem categoria".
 */
export const CATEGORIAS_YOUTUBE: Record<string, string> = {
  '1': 'Filmes e animação',
  '2': 'Carros e veículos',
  '10': 'Música',
  '15': 'Animais',
  '17': 'Esportes',
  '19': 'Viagens e eventos',
  '20': 'Jogos',
  '22': 'Pessoas e blogs',
  '23': 'Comédia',
  '24': 'Entretenimento',
  '25': 'Notícias e política',
  '26': 'Guias e estilo',
  '27': 'Educação',
  '28': 'Ciência e tecnologia',
  '29': 'ONGs e ativismo',
}

export function nomeCategoria(valor: string | null | undefined): string {
  const texto = (valor ?? '').trim()
  if (!texto) return 'Sem categoria'
  if (/^\d+$/.test(texto)) return CATEGORIAS_YOUTUBE[texto] ?? 'Outras'
  return texto
}
