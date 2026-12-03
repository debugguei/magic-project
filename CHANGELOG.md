# Changelog

## 1.9 (2026-12-02)

App (repo-dev-mobile)
- Busca separada em **Cartas** e **Coleção**, com filtros de formato, cores, tipo, custo de mana, edição e raridade; opção de mostrar cada edição separada
- Nome, tipo e texto da carta em português quando existe edição em português
- Preço também no detalhe de cartas que ainda não estão na coleção
- Atualização do APK passa a instalar por cima (chave de assinatura fixa, versionCode crescente, link fixo em Releases)
- Segurança: limite de tentativas no login, sessão encerrada ao trocar a senha, cabeçalhos de segurança, senha de até 72 caracteres
- **Esqueci minha senha**: link por e-mail (Brevo) → página pra criar senha nova → salva no banco. Link vale 1 h, uso único, guardado só como hash.
- Resultado do scan aparece no topo da tela, o detalhe da carta abre direto e tem botão de voltar
- Botão "Escanear outra carta"
- Preço estimado das cartas (Scryfall, em dólar convertido pra real), no detalhe, na coleção e no perfil
- Excluir carta (no detalhe) e excluir várias de uma vez (modo seleção), com confirmação
- Trocar a foto da carta por outra arte do Scryfall (edição e número mudam junto)
- Tela de Configurações: nome, @usuário, e-mail, senha, formato favorito e idioma
- Perfil novo: cartas únicas, valor estimado, raridades, mais valiosas e últimas adicionadas
- Aviso "Nova versão disponível" quando o site publicado tem uma versão mais nova
- Versão do app aparece em Configurações
- Mais rápido: miniaturas leves, imagens com carregamento tardio, lista que só desenha o que está na tela
- Logo do app

API (api-core)
- Novas rotas: `GET /collection/prices`, `PATCH /collection/:id/image`, `DELETE /collection/:id`, `GET /cards/prints`
- Novas rotas de conta: `PATCH /profile/handle`, `PATCH /profile/email`, `POST /profile/password`
- `PATCH /profile/username` agora muda só o nome (o @ não muda junto)
- Compressão gzip das respostas (precisa do pacote `compression`; sem ele a API segue sem gzip)

Visão (repo-processamento-imagem)
- Notebook de treino usa GPU quando existe e guarda o modelo anterior em `models/anterior/`

Como subir
1. `npm run build` no `repo-dev-mobile` (gera o carimbo de versão)
2. `node infra/empacotar-discloud.mjs` e subir só o `magic-api.zip`
3. Gerar o APK pelo GitHub Actions (Android: versionName 1.9, versionCode 9)

Observação: a versão do app fica em `repo-dev-mobile/package.json`; a do Android, em `android/app/build.gradle`. Nas próximas versões, mude os dois (e aumente o versionCode).
