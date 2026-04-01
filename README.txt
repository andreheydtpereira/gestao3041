Prometeon 30.4.1

Versão revisada para GitHub Pages usando Firebase CDN clássico:
- firebase-app.js
- firebase-auth.js
- firebase-firestore.js

Não usar bloco type="module" do Firebase nessa versão.

Passos:
1. publique firestore.rules
2. suba index.html, style.css e app.js no GitHub Pages
3. confirme que Authentication > Email/Password está ativado
4. confirme que existe users/{UID} no Firestore
5. confirme que o domínio do GitHub está autorizado no Authentication
