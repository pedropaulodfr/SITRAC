# Página de apresentação do SITRAC

Página única, estática (HTML + CSS, sem JavaScript), separada do sistema. Não depende de nada fora desta pasta,
exceto o link da política de privacidade, que aponta para `https://sitrac.spaceapps.online/privacidade`.

- `index.html` — conteúdo e textos (contato: sitracgestao@gmail.com)
- `style.css` — estilos (cores e fontes da marca)
- `img/` — símbolo e 4 capturas do ambiente de demonstração (dados fictícios)
- `video/` — vídeo vertical de 30 s (1,3 MB) e a imagem de capa
- `fonts/` — Fira Sans e Big Shoulders Stencil (arquivos locais)

Para ver no computador, sirva a pasta por http (abrir o arquivo direto bloqueia as fontes), por exemplo:
`npx serve site`

No ar: https://sitrac.pages.dev (projeto `sitrac` no Cloudflare Pages, conta Pedropaulodfr@outlook.com, publicado em 15/12/2026).

Para atualizar depois de editar a pasta: `npx --registry=https://registry.npmjs.org/ wrangler pages deploy site --project-name sitrac` (precisa estar logado: `wrangler login`).
Outra opção: no painel da Cloudflare, Workers e Pages, projeto sitrac, Create deployment, e arrastar a pasta `site/`. Não precisa de build.
Quando houver domínio próprio, acrescente no `<head>` as tags `og:url` e `og:image` com endereço completo.
