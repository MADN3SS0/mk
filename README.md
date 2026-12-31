# MK 1.3

App de mensagens para turmas e grupos pequenos (HTML/CSS/JS + Supabase + GitHub Pages), sem serviços pagos.

## Novo na 1.3
- **Notas de voz** até 15 segundos.
- **Enquetes** em grupos (2 a 6 opções, um voto por pessoa, votos anónimos ou identificados; fecha quem criou ou os admins).
- **Lembretes** fixados no topo do grupo, com data (criar: qualquer membro; apagar: quem criou ou os admins).
- **Reações** (uma por pessoa em cada mensagem; toca na mensagem para reagir e ver quem reagiu).
- **Silenciar conversa**: sem som e sem contar no título do separador; as não lidas continuam a acumular.
- **Pesquisa** por texto e por datas dentro de cada conversa.
- **Ícones** desenhados em vez de emojis nos botões.

## O que já tinha
Conversas diretas e grupos privados, amizades, "Vista", emojis, GIFs (Klipy), fotos, avatares, proteção contra spam, administração, recuperação de palavra-passe, texto maior no telemóvel e zoom bloqueado.

## Atualizar da 1.1 para a 1.3
1. No Supabase, **SQL Editor**: executa `sql/004_v13.sql` **uma vez**. Não apaga nada.
2. No GitHub, substitui `index.html`, `css/styles.css`, `js/app.js` e `README.md`. **Não mexas no `config.js`.**
3. Atualiza o site (Ctrl + F5 no PC).

## Instalar de raiz
1. Projeto Supabase (região europeia), sem cartão.
2. SQL Editor, por ordem: `001_schema.sql`, `002_rls.sql`, `003_functions.sql`, `004_v13.sql`.
3. Realtime > Settings: desligar "Allow public access to channels".
4. Authentication: email ativo com confirmação; Site URL e Redirect URLs com o endereço do GitHub Pages; SMTP próprio (ex.: Gmail com palavra-passe de aplicação, porta 465).
5. `config.js`: URL, chave publishable e (opcional) chave Klipy. Nunca a chave secret.
6. GitHub Pages: branch `main`, pasta raiz.
7. Administrador: `update public.profiles set role = 'admin' where username = 'o_teu_username';`

## Privacidade
- Ligações cifradas (TLS), mas sem cifragem ponta a ponta: quem gere o projeto Supabase pode ler mensagens e ver votos, mesmo os anónimos para os colegas.
- Fotos e áudios das conversas são privados e abrem por links temporários (24 h). Fotos de perfil são públicas para quem tiver o endereço.
