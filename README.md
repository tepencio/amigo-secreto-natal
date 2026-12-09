# 🎄 Amigo Secreto de Natal

App web para organizar o Amigo Secreto de Natal e mandar para cada pessoa um **link secreto individual** pelo WhatsApp. Ninguém vê o resultado do sorteio, nem o organizador.

- Sem cadastro, sem servidor e sem dependências: HTML, CSS e JavaScript (ES Modules).
- Funciona em qualquer hospedagem estática gratuita (Netlify, GitHub Pages, Vercel).
- Pensado primeiro para o celular, que é onde os convidados vão abrir o link.

---

## ✨ Como funciona

1. **Dados do evento**: nome da festa, data, valor sugerido e um recado (local, horário, dicas).
2. **Participantes**: nome (obrigatório) e WhatsApp com DDD (opcional). Dá para colar vários nomes de uma vez, um por linha (`Ana, 11987654321`).
3. **Restrições** (opcional): "Fulano não pode tirar Ciclano". A opção **restrição mútua** vem marcada, ideal para casais.
4. **Realizar Sorteio**: o app sorteia respeitando todas as regras (ninguém tira a si mesmo). Se as restrições tornarem o sorteio impossível, ele explica o motivo.
5. **Enviar os links**: cada pessoa ganha um cartão com **Enviar no WhatsApp** (mensagem de Natal pronta com o link), **Copiar link** e a marcação **Enviado**.
6. O convidado abre o link, toca no presente 🎁 e descobre quem tirou, com confetes. Depois pode tocar em **Esconder novamente**.

Tudo fica salvo automaticamente no navegador do organizador (`localStorage`). Atualizar a página não apaga nada.

### 🔒 Sigilo

- A tela do organizador **nunca** mostra quem tirou quem. O app nem guarda essa lista: depois do sorteio só ficam salvos os links cifrados.
- Cada link carrega um token cifrado (HMAC-SHA-256 em modo contador) com salt aleatório e selo de integridade. Não dá para ler o nome sorteado olhando a URL, cada sorteio gera tokens diferentes e um link alterado ou cortado é recusado com uma mensagem amigável.
- Sendo honesto: como não existe servidor, a chave fica no código do app. Isso impede espiadas e curiosos, que é o que importa num amigo secreto, mas não resiste a alguém que se dedique a fazer engenharia reversa do JavaScript.

---

## 💻 Rodar no seu computador

Pré-requisito: [Node.js](https://nodejs.org) 18 ou mais recente (só para o servidor local e os testes; o app não usa nenhum pacote).

```bash
npm start
```

Depois acesse **http://localhost:8080**. Para usar outra porta: `PORT=3000 npm start`.

> **Por que não abrir o `index.html` direto?** Alguns navegadores (como o Chrome) bloqueiam módulos JavaScript em páginas abertas como arquivo (`file://`). Se isso acontecer, o app mostra um aviso. Use `npm start` ou publique a pasta.

> ⚠️ **Links gerados em `localhost` só funcionam no seu computador.** Para mandar pelo WhatsApp, publique o app (próxima seção). Se você fizer o sorteio localmente, o app mostra um campo para colar a URL publicada, e os links já saem certos para o celular.

## 🧪 Rodar os testes

```bash
npm test
```

Os testes usam apenas `node:test` e `node:assert/strict` e cobrem:

- sorteio: ninguém tira a si mesmo, permutação completa, restrições simples e mútuas (casais), casos impossíveis (menos de 3 pessoas, alguém bloqueado, impossibilidade por combinação) e aleatoriedade;
- tokens: ida e volta com acentos do português e emojis, URL-safe, nomes não aparecem no token, tokens únicos por sorteio, detecção de tokens corrompidos ou truncados, funcionamento sem `crypto.subtle`;
- participantes, mensagens do WhatsApp, armazenamento e o servidor estático (incluindo proteção contra *path traversal*).

---

## 🌍 Publicar de graça (para mandar os links no WhatsApp)

O app é só um conjunto de arquivos estáticos. Publique **a pasta inteira** (com `index.html`, `styles.css` e `src/`).

### Opção 1: Netlify Drop (mais fácil, sem conta de Git)

1. Acesse **https://app.netlify.com/drop**.
2. Arraste a pasta do projeto para a página.
3. Em segundos você recebe um endereço tipo `https://nome-aleatorio.netlify.app`. Pronto!
4. (Opcional) Crie uma conta grátis para manter o site no ar e escolher um nome mais bonito.

### Opção 2: GitHub Pages

1. Crie um repositório no GitHub e envie os arquivos do projeto.
2. No repositório, vá em **Settings → Pages**.
3. Em **Source**, escolha **Deploy from a branch**, selecione a branch `main` e a pasta `/ (root)`, depois clique em **Save**.
4. Em cerca de 1 minuto o site fica disponível em `https://SEU-USUARIO.github.io/NOME-DO-REPOSITORIO/`.

### Opção 3: Vercel

1. Acesse **https://vercel.com/new** e importe o repositório do GitHub (ou use `npx vercel` na pasta).
2. Em *Framework Preset*, escolha **Other**. Não precisa de comando de build.
3. Clique em **Deploy**.

### Depois de publicar

1. Abra o endereço publicado **no navegador onde vai organizar**. Os dados salvos ficam por navegador e por endereço, então o que você fez em `localhost` não aparece automaticamente no site publicado.
2. Cadastre o grupo, faça o sorteio e toque em **Enviar no WhatsApp** em cada cartão.
3. Ou, se já sorteou localmente, cole a URL publicada no aviso amarelo da etapa 4: os links passam a apontar para o site publicado.

---

## 📁 Estrutura

```
index.html            Página única (modo organizador + modo revelação)
styles.css            Tema natalino responsivo (mobile-first)
src/
  main.js             Interface, eventos, acessibilidade e animações
  draw.js             Sorteio (backtracking aleatorizado + detecção de impossibilidade)
  crypto.js           Tokens cifrados e autenticados em Base64URL (JS puro, síncrono)
  whatsapp.js         Mensagem de Natal, link de revelação e URL do WhatsApp
  participants.js     Regras de participantes e restrições
  storage.js          Persistência segura no localStorage
  snow.js             Neve em <canvas> (respeita "reduzir movimento")
scripts/serve.mjs     Servidor estático em Node.js puro (npm start)
tests/                Testes automatizados (node --test)
```

## ❓ Dúvidas comuns

- **Alguém perdeu o link.** Abra o app no mesmo navegador em que fez o sorteio e reenvie pelo cartão da pessoa. Os links continuam os mesmos.
- **Mudei a data ou o recado depois do sorteio.** Os links já enviados mostram os dados antigos. O app avisa e você pode usar **Refazer sorteio** (aí é preciso reenviar todos os links).
- **Preciso incluir ou tirar alguém depois do sorteio.** Use **Editar e descartar sorteio**, ajuste a lista e sorteie de novo.
- **"Link inválido".** O link chegou incompleto. Peça ao organizador para reenviar.

Feliz Natal! 🎅🎁✨
