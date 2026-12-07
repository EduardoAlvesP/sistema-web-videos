import { resolverOg, urlAbsoluta } from '#services/og'
import edge from 'edge.js'
import { addCollection, edgeIconify } from 'edge-iconify'
import lucideIcons from '@iconify-json/lucide/icons.json' with { type: 'json' }

edge.use(edgeIconify)
addCollection(lucideIcons)

// Open Graph (components/meta.edge): URL absoluta e og com os padrões do site
edge.global('resolverOg', resolverOg)
edge.global('urlAbsoluta', urlAbsoluta)
