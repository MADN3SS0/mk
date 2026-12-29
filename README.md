# MK

App de mensagens privada: HTML/CSS/JS + Supabase + GitHub Pages. Sem serviços pagos.

## Configuração (por esta ordem)

1. **Supabase**: cria um projeto (região europeia). Não associes cartão.
2. **SQL Editor**: executa `sql/001_schema.sql`, depois `002_rls.sql`, depois `003_functions.sql`. Cada um uma só vez, num projeto novo.
3. **Realtime > Settings**: desliga "Allow public access" (só canais privados).
4. **Authentication > Providers > Email**: ativo, com "Confirm email" ligado; palavra-passe mínima de 8 caracteres.
5. **Email (obrigatório)**: o envio integrado do Supabase só entrega à equipa do projeto. Usa o teu Gmail:
   - Ativa a verificação em 2 passos na conta Google e cria uma "palavra-passe de aplicação" (myaccount.google.com/apppasswords).
   - Em Authentication > Emails > SMTP Settings: host `smtp.gmail.com`, porta `465`, utilizador = o teu Gmail, palavra-passe = a de aplicação, remetente = o teu Gmail, nome "MK".
   - Essa palavra-passe fica só no Supabase, nunca nos ficheiros do site. Convém usar um Gmail criado para a app.
6. **GitHub**: cria um repositório, envia todos os ficheiros e ativa Settings > Pages (branch `main`, pasta raiz).
7. **Authentication > URL Configuration**: em *Site URL* e *Redirect URLs* põe o endereço exato do Pages (ex.: `https://nome.github.io/mk/`).
8. **config.js**: URL do projeto e chave `anon`/`publishable`. Nunca a `service_role`.
9. **GIFs (opcional)**: cria uma chave em partner.klipy.com e põe-na em `KLIPY_KEY`. Esta chave fica visível no site.
10. **Administrador**: cria a tua conta no site, confirma o email e corre no SQL Editor:

    ```sql
    update public.profiles set role = 'admin' where username = 'o_teu_username';
    ```

## Testar antes de partilhar

- Regista duas ou três contas (emails diferentes), faz amizade, cria um grupo.
- Confirma o "Vista", os GIFs, as fotos, o bloqueio anti-spam e a recuperação de palavra-passe.
- `…/test/latency.html` mede a latência com 28 ligações (30 mensagens, ficam gravadas). Gasta cerca de 840 entregas da quota.

## A saber

- Qualquer pessoa com o link pode registar-se. Para fechar: ⚙️ > "Aprovar novas contas manualmente".
- As mensagens viajam cifradas (TLS), mas não são cifradas ponta a ponta: quem gere o projeto Supabase consegue lê-las.
- As fotos de perfil são públicas para quem tiver o URL. As fotos enviadas nas conversas só os membros as abrem, através de um link temporário (24 h) que funciona para quem o receber.
- Ficheiros enviados não são apagados automaticamente; vê o uso em Storage.
- O projeto grátis pausa após uma semana sem atividade.
