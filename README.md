# MK 1.2

App de mensagens privada para turmas e grupos pequenos. Funciona no navegador (PC e telemóvel) e não tem serviços pagos.

**Versão 1.2**: zoom bloqueado, texto maior no telemóvel, GIFs, fotos, "Vista", administração e proteção contra spam.

## O que tem

- **Conversas diretas e grupos**, com nome e foto do grupo.
- **Amizades** por username. Só amigos aceites podem conversar ou entrar nos mesmos grupos.
- **Balões** verdes para as tuas mensagens e brancos para os outros, com cauda e animação ao aparecer.
- **"Vista"**: mostra quem já leu, em conversas diretas e em grupos.
- **Emojis** e **GIFs** (pesquisa e populares, via Klipy).
- **Fotos** nas conversas, comprimidas no envio para poupar tráfego.
- **Fotos de perfil**: carregas a tua ou escolhes entre 12 avatares.
- **Proteção contra spam**: até 3 GIFs seguidos e depois 1 a cada 3 segundos. Repetir a mesma mensagem mais de 3 vezes bloqueia durante 10 segundos. Aparece o aviso "Calma, escreve mais devagar".
- **Administração** (⚙️, só para administradores): aprovar contas, bloquear utilizadores, redefinir palavras-passe, ajustar limites e ver o consumo do mês.
- **Recuperação de palavra-passe** por email.

## Novidades na 1.1

- **Zoom bloqueado** no telemóvel (pinça e duplo toque) e no PC (Ctrl + roda, Ctrl +/-).
- **Texto maior** no telemóvel, nas mensagens, nomes e botões.
- **Proteção contra spam feita no servidor.** Antes, o cliente podia ser contornado. Agora a base de dados recusa os envios em excesso e não há forma de os contornar pela API.
- **Mensagens entregues em tempo real** através de canais privados. Só os membros de uma conversa a ouvem.
- **Recibos de leitura** com debounce de 5 segundos, para poupar a quota gratuita.
- **Pré-visualização de imagens** com compressão no envio (máximo 200 KB).
- **Testes de segurança** da base de dados (25 verificações): um não membro não lê nada, um banido não envia, a API não contorna os limites.
- **Teste de latência** em `test/latency.html`, com 28 ligações.

## Configuração

1. **Supabase**: cria um projeto na região Londres ou Frankfurt. Não associes cartão.
2. **SQL Editor**: executa por ordem `sql/001_schema.sql`, `sql/002_rls.sql` e `sql/003_functions.sql`. Num projeto novo, cada um só uma vez.
3. **Realtime > Settings**: desliga "Allow public access to channels".
4. **Authentication > Providers > Email**: ativo, com "Confirm email" ligado. Palavra-passe mínima de 8 caracteres.
5. **Email**: o envio integrado do Supabase só entrega à equipa do projeto. Para a turma, configura SMTP com um Gmail dedicado: ativa a verificação em 2 passos, cria uma palavra-passe de aplicação em myaccount.google.com/apppasswords e, em **Authentication > Emails > SMTP Settings**, usa `smtp.gmail.com`, porta `465`, o Gmail como utilizador e remetente, e a palavra-passe de aplicação. Essa palavra-passe fica só no Supabase.
6. **Authentication > URL Configuration**: Site URL e Redirect URLs com o endereço do GitHub Pages, por exemplo `https://o-teu-nome.github.io/mk/`.
7. **config.js**: preenche `SUPABASE_URL` e `SUPABASE_ANON_KEY` (a chave **publishable**). Nunca a `service_role` nem a `secret`. Se quiseres GIFs, preenche `KLIPY_KEY` com a chave de partner.klipy.com.
8. **GitHub Pages**: repositório público, branch `main`, pasta raiz.
9. **Administrador**: cria a tua conta, confirma o email e corre no SQL Editor:

    ```sql
    update public.profiles set role = 'admin' where username = 'o_teu_username';
    ```

## Testar antes de convidar a turma

- Cria duas ou três contas com emails diferentes, faz amizade e um grupo.
- Confirma "Vista", GIFs, fotos e o aviso de spam.
- Testa a recuperação de palavra-passe.
- Opcional: `test/latency.html` mede a latência com 28 ligações (gasta cerca de 840 entregas da quota).

## Privacidade e limites

- Qualquer pessoa com o link pode criar conta, a não ser que atives **Aprovar novas contas manualmente** no painel.
- As mensagens viajam cifradas (TLS), mas não são cifradas ponta a ponta. Quem gere o projeto Supabase consegue lê-las.
- As fotos de perfil são públicas para quem tiver o endereço. As fotos das conversas só são abertas pelos membros, através de links temporários de 24 horas.
- O plano grátis pausa o projeto após uma semana sem atividade, e tem limites de 2 milhões de mensagens em tempo real por mês. Sem cartão, não há cobranças.
- A chave da Klipy fica visível no `config.js`, porque o repositório é público. Se houver abuso, gera outra.
