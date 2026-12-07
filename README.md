# videoboxd

Registre, avalie e comente os vídeos do YouTube que você assistiu. Trabalho da matéria de Desenvolvimento Web (UFRRJ).

O site permite:

- cadastrar-se, entrar e sair (sessão com cookie);
- enviar um vídeo do YouTube por URL ou ID e assisti-lo embutido na página;
- buscar vídeos por título, filtrar por tag e ordenar;
- marcar como assistido, com data e nota de 1 a 5 (opcional), e reassistir;
- escrever review, curtir e comentar reviews de outras pessoas;
- guardar vídeos em "Assistir depois" e escolher até 5 favoritos para a vitrine do perfil;
- seguir pessoas e ver o feed de atividade de quem se segue;
- assistir junto, em sala com player sincronizado e chat (watch party);
- remover vídeos do acervo e consultar usuários e vídeos no painel admin.

## Prints

| Tela                                                  | Print                                                 |
| ----------------------------------------------------- | ----------------------------------------------------- |
| Login                                                 | ![Login](docs/img/01-login.png)                       |
| Home                                                  | ![Home](docs/img/02-home.png)                         |
| Buscar vídeos, com filtro de tag e ordenação          | ![Busca](docs/img/03-buscar-videos-tag-ordenacao.png) |
| Detalhe do vídeo, com reviews, curtidas e comentários | ![Detalhe](docs/img/04-detalhe-video-reviews.png)     |
| Enviar vídeo                                          | ![Enviar](docs/img/05-enviar-video.png)               |
| Perfil                                                | ![Perfil](docs/img/06-perfil.png)                     |
| Feed                                                  | ![Feed](docs/img/07-feed.png)                         |
| Sala de watch party                                   | ![Sala](docs/img/08-sala-watch-party.png)             |
| Painel admin (vídeos)                                 | ![Admin](docs/img/09-admin-videos.png)                |
| Mobile (390 px): detalhe do vídeo                     | ![Mobile](docs/img/10-mobile-detalhe-video.png)       |
| Editar módulos do perfil                              | _pendente_ (`docs/img/11-editar-modulos.png`)         |

Os prints foram tirados com a base de demonstração (seção abaixo).

## Como rodar

Requisitos: **Node >= 24**, Docker (ou um Postgres próprio) e Git.

```bash
docker compose up -d          # sobe SÓ o Postgres vazio (db/user/senha: ytboxd)
cp .env.example .env
npm install
node ace generate:key         # preenche APP_KEY no .env
node ace migration:run        # cria todas as tabelas
node ace db:seed              # opcional: contas e vídeos de demonstração
npm run dev                   # http://localhost:3333
```

O banco, o usuário e o container do `docker-compose.yml` se chamam `ytboxd`. Para Postgres na nuvem, use `DB_SSL=true` no `.env`.

Testes e verificações (o CI roda o mesmo):

```bash
node ace test
npm run lint
npm run typecheck
node ace build
```

## Link de compartilhamento

`/v/:id` é a rota pública de um vídeo: entrega só as meta tags Open Graph (título, thumbnail, nota média) para a prévia no WhatsApp e leva quem está logado ao app. Em produção, **`APP_URL` precisa ser a URL pública real** (com https): `og:url` e `og:image` saem absolutos a partir dela, e sem isso a imagem não aparece na prévia.

## Base de demonstração e contas (seeds)

Para gravar a apresentação sem cadastrar nada na mão:

```bash
docker compose up -d          # Postgres
node ace migration:run        # tabelas
node ace db:seed              # 5 contas, 10 vídeos reais do YouTube, registros, reviews, watchlist e vitrine
npm run dev                   # http://localhost:3333
```

| Conta                  | Papel                       | Senha      |
| ---------------------- | --------------------------- | ---------- |
| `admin@videoboxd.test` | admin                       | `12345678` |
| `ana@videoboxd.test`   | usuário                     | `12345678` |
| `bruno@videoboxd.test` | usuário                     | `12345678` |
| `carla@videoboxd.test` | usuário                     | `12345678` |
| `davi@videoboxd.test`  | usuário (não segue ninguém) | `12345678` |

- Admin e Ana têm cerca de um ano de registros (para a grade de atividade e os gráficos), e a Ana
  tem módulos do perfil escolhidos, numa ordem diferente do padrão.
- Rodar `db:seed` de novo não duplica nada.
- O seeder só roda em `development` e `testing`; com `NODE_ENV=production` ele é ignorado.
- Para recomeçar do zero: `node ace migration:fresh --seed`.
- Factories para testes ficam em `database/factories/`, por exemplo
  `UserFactory.apply('admin').create()` ou `RegistroFactory.with('review').create()`.

## Perfil modular

O dono do perfil escolhe e ordena **módulos** em `/perfil/modulos` ("Editar módulos" no perfil);
quem visita vê os módulos dele, entre a vitrine e os assistidos. Sem escolha, vale o padrão
(atividade, estatísticas, mais visto, review em destaque).

| Módulo             | Largura | O que mostra                                                           |
| ------------------ | ------- | ---------------------------------------------------------------------- |
| Atividade          | cheia   | grade de 53 semanas com os registros por dia (últimos 12 meses)        |
| Vídeos por mês     | cheia   | linha com os vídeos registrados por mês                                |
| Nota média por mês | cheia   | linha com a média das notas por mês (mês sem nota = lacuna)            |
| Estatísticas       | meia    | vídeos, duração, nota média e distribuição, canal, sequência e mais    |
| Mais visto         | meia    | o vídeo mais reassistido, com o carimbo "ASSISTIDO N×"                 |
| Review em destaque | meia    | a mais curtida, a mais comentada ou uma review escolhida pelo dono     |
| Citação            | cheia   | um trecho de até 200 caracteres e a fonte, numa linha só dela (máx. 2) |
| GIF                | meia    | uma imagem por link https validado (máx. 2)                            |

- **Formato** (`users.perfil_config`, JSONB; `NULL` = padrão):
  `{ "versao": 1, "modulos": [ { "tipo": "atividade" }, { "tipo": "review_destaque", "criterio": "curtidas" } ] }`.
  Até 8 módulos; cada tipo tem máximo de ocorrências e campos próprios. Tipos, rótulos, larguras e
  campos ficam num registry só, em `app/services/perfil_modulos_service.ts`. Campo fora da lista do
  tipo é descartado ao salvar, e a leitura revalida tudo: tipo desconhecido é ignorado, nunca quebra
  a página.
- **Citação em linha própria**: ocupa as duas colunas e o cartão tem a altura do texto
  (`h-fit self-start`, sem esticar para igualar vizinho). Texto em 18px, até ~70ch por linha,
  `break-words` para não estourar no celular; a fonte fica embaixo à direita, em Courier Prime.
- **Review em destaque, modo manual**: `{ "tipo": "review_destaque", "criterio": "manual", "reviewId": 12 }`.
  `reviewId` só é guardado no modo manual (com `curtidas`/`comentarios` ele é descartado), e ao
  salvar o service confere que a review é do próprio dono (review → registro → `user_id`); review
  de outra pessoa ou inexistente dá o mesmo erro, "Escolha uma das suas reviews.". A tela de edição
  lista as 100 reviews mais recentes do dono numa consulta só. **Fallback**: a posse é conferida
  de novo a cada leitura; se a review foi excluída ou deixou de ser do dono, o módulo mostra a
  mais curtida, sem erro. Config antiga sem `reviewId` continua valendo.
- **Gráficos em SVG gerado no servidor**, sem biblioteca de gráficos: `app/services/grafico_service.ts`
  tem a função pura `linha()`, que calcula coordenadas, trechos da linha e eixos; o template Edge só
  desenha. Cada gráfico tem `<title>`, `<desc>` e uma tabela oculta (para leitor de tela) com os
  mesmos números. Os 12 meses saem do Postgres com `generate_series` (uma consulta).
- **GIF**: o servidor grava só a URL; não baixa nem faz proxy da imagem. Regras (função
  `validarUrlImagem`, conferidas ao salvar **e de novo ao ler**): só `https`, até 500 caracteres,
  sem usuário:senha, sem porta, host não pode ser IP, `localhost`, `.local` ou `.internal`; o caminho
  termina em `.gif`, `.webp`, `.png`, `.jpg` ou `.jpeg`, ou o host é do Giphy, Tenor ou Imgur
  (lista em `HOSTS_IMAGEM_PERMITIDOS`); `.svg` e `.html` são recusados sempre. A imagem sai com
  `referrerpolicy="no-referrer"` e `loading="lazy"`; se não carregar, vira "Imagem indisponível".
  Citação e alt são texto, sempre escapados pelo Edge.
- Datas: `data_assistido` é `date`; "hoje" é o relógio do app (`TZ` do `.env`, UTC por padrão).
- A duração total soma `videos.duracao_segundos` de cada registro; como o oEmbed não informa a
  duração, hoje esse número fica em 0 e o módulo avisa quantos registros não têm duração.

## O banco é versionado por migrations (não por .sql)

O Docker só entrega um Postgres **vazio**. Quem cria as tabelas são as migrations em
`database/migrations/`, que funcionam como o Git do banco:

| Comando                                 | O que faz                              |
| --------------------------------------- | -------------------------------------- |
| `node ace migration:status`             | mostra o que já foi aplicado           |
| `node ace migration:run`                | aplica as pendentes                    |
| `node ace migration:rollback`           | desfaz o último lote                   |
| `node ace migration:rollback --batch=0` | desfaz tudo                            |
| `node ace migration:fresh`              | apaga tudo e roda de novo (só em dev!) |

**Regra do time:** nunca edite uma migration que já foi para o `main`. Mudou o modelo? Crie
uma migration nova (`node ace make:migration add_x_to_y`).

Depois de `migration:run`, o Lucid regenera `database/schema.ts` (classes com as colunas).
**Não edite esse arquivo** — as relações ficam em `app/models/*.ts`, que estendem essas classes.

## Arquitetura e decisões

Formato: decisão — motivo.

- AdonisJS 7 + TypeScript + Lucid + Postgres — stack definida pela matéria.
- Edge no servidor, Alpine só onde há interação (abrir formulário de tags, comentar, confirmar remoção, avisos); Vite + Tailwind v4 para o CSS — telas funcionam sem JS na maior parte (busca, filtros e abas são links e formulários GET).
- Regras de negócio em `app/services` (feed, sala, seguidores, tags, favoritos, curtidas e comentários, vídeo, cliente do YouTube); consultas simples de leitura ainda ficam em alguns controllers.
- Autenticação por sessão com cookie e senha com hash (scrypt), rate limit de 5 tentativas por minuto no login e no cadastro (e 10 mensagens por minuto no chat da sala), Shield com CSP, X-Frame-Options, nosniff e HSTS, CSRF em POST/PUT/PATCH/DELETE e escape automático do Edge — proteção contra os problemas mais comuns sem código próprio. O limitador usa memória: com mais de um processo, trocar por Redis.
- PUT e DELETE por method spoofing (`?_method=`) e redirect depois de POST (PRG) — formulários HTML só enviam GET e POST; o redirect evita reenvio ao recarregar.
- Nota opcional por registro, sem unique em (usuário, vídeo), para permitir reassistir; review 1:1 com o registro (unique em `registro_id`) — cada vez que se assiste pode ter nota e texto próprios.
- "Amigos" nas reviews do vídeo = quem eu sigo (follow de mão única); a etiqueta "Amigos" no perfil exige follow mútuo — a tabela `seguidores` guarda só o follow, a amizade é regra de negócio.
- Feed é um `UNION ALL` (registros e vídeos enviados) paginado no banco, com índices dedicados — não carrega tudo na memória.
- Remoção de vídeo: hard delete com `ON DELETE CASCADE`. Admin sempre pode; quem publicou só enquanto ninguém mais registrou o vídeo.
- Tags na versão enxuta: a tag é do vídeo, atribuída por quem publicou ou por admin (máx. 5); o slug da URL é calculado do nome.
- Watch party em tempo real com Transmit (SSE): o host comanda o player pela IFrame API e os demais seguem; o chat tem limite de mensagens.
- Dados do YouTube pelo `app/services/youtube_client.ts`, que usa o endpoint oEmbed (título, capa e canal). Não usa a YouTube Data API e **não exige chave nem variável de ambiente**; por isso duração e categoria não são preenchidas. O cliente é isolado para poder ser trocado e para os testes não acessarem a rede.
- IDs numéricos nas URLs (`/videos/12`) — simples de implementar; UUID ou slug seria melhoria.
- Testes com Japa (suítes `unit` e `functional`), factories e seeds em `database/`, CI no GitHub Actions (`ci.yml`: lint, typecheck, build, migrations e testes).
- Páginas de erro (403, 404, 429, 500) e estados vazios em português, sem expor stack nem mensagem interna.

## Diagrama do modelo

```mermaid
erDiagram
  users ||--o{ videos : publica
  canais ||--o{ videos : tem
  videos ||--o{ video_tag : ""
  tags ||--o{ video_tag : ""
  users ||--o{ registros : assiste
  videos ||--o{ registros : ""
  registros ||--o| reviews : "0..1"
  reviews ||--o{ comentarios : ""
  reviews ||--o{ curtidas_review : ""
  users ||--o{ comentarios : escreve
  users ||--o{ curtidas_review : da
  users ||--o{ seguidores : "segue / é seguido"
  users ||--o{ favoritos : "vitrine (máx. 5)"
  videos ||--o{ favoritos : ""
  users ||--o{ watchlist : ""
  videos ||--o{ watchlist : ""
  users ||--o{ interacoes : ""
  videos ||--o{ interacoes : ""
  users ||--o{ listas : ""
  listas ||--o{ lista_video : ""
  videos ||--o{ lista_video : ""
  videos ||--o{ salas : ""
  salas ||--o{ sala_participantes : ""
  salas ||--o{ mensagens_sala : ""
```

## Estrutura de pastas

```text
app/controllers/    controllers HTTP (admin/ para o painel)
app/services/       regras de negócio e cliente do YouTube
app/models/         models Lucid e relações
app/validators/     validação de entrada (VineJS)
app/middleware/     auth, guest e admin
app/exceptions/     handler de erros e páginas de erro
config/             configuração do Adonis (shield, limiter, sessão, transmit)
database/migrations banco versionado por migrations
database/factories  factories para testes e seeds
database/seeders    base de demonstração
resources/views/    telas e componentes Edge
resources/css, js   Tailwind v4, Alpine e o JS da sala
start/              rotas, kernel, limiter, validator, inflector
tests/              suítes unit e functional (Japa)
docs/               backlog (TASKS.md) e prints (img/)
```

## Limitações conhecidas e próximos passos

- Comentário não pode ser editado nem respondido; review tem editar e excluir.
- Sem recomendação de vídeos; busca só por título e sem ignorar acentos (exigiria a extensão `unaccent`).
- Listas personalizadas, busca e favoritos de canal, playlist, retomar de onde parou e ranking por tag estão no backlog (`docs/TASKS.md`); as tabelas `listas`, `lista_video` e `interacoes` já existem, mas sem telas.
- Sem internacionalização: todo o texto está em português.
- Sem upload próprio de vídeo: só embed do YouTube. Foto do perfil é uma URL.
- Falta duração e categoria do vídeo (oEmbed não devolve).
- Em uma URL que não existe, o cabeçalho da página 404 não sabe se há sessão (a rota não passa pelos middlewares) e mostra "Entrar".
- IDs numéricos nas URLs e limitador de requisições em memória.

## Plurais em português

`start/inflector.ts` ensina o Adonis a pluralizar `canal→canais`, `interacao→interacoes`,
`seguidor→seguidores`. Sem isso ele gera nomes de classe como `CanaiSchema`.
Tabela nova com plural irregular? Adicione a regra lá **antes** de gerar o schema.
