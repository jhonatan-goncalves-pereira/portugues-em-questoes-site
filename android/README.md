# App Android (APK) — Português em Questões

O app Android é uma **Trusted Web Activity (TWA)**: abre o PWA
`https://portugues-em-questoes-site.vercel.app/quiz.html` em tela cheia, usando o Chrome do aparelho.
Login, progresso, plano e checkout são os mesmos do site, sem código duplicado.

| Item | Valor |
|---|---|
| Pacote (applicationId) | `br.com.portuguesemquestoes.app`. **Nunca mude**: outro id vira outro app. |
| Versão atual | `versionName 1.0.0`, `versionCode 1` |
| SDK | minSdk 24 (Android 7.0), targetSdk/compileSdk 36 |
| Biblioteca | `com.google.androidbrowserhelper:androidbrowserhelper:2.8.0` |
| Download | `https://portugues-em-questoes-site.vercel.app/downloads/portugues-em-questoes.apk` |
| Certificado (SHA-256) | `4E:25:A8:CB:E1:4A:53:1C:D2:82:C2:93:0E:1C:3A:8E:00:DD:AC:0A:93:8C:90:3D:B7:CB:F1:BA:8E:85:F7:7B` |

## Por que abre sem barra de navegador

O Chrome confere se o site autoriza o app: `/.well-known/assetlinks.json` precisa ter o pacote acima e o
SHA-256 do **mesmo certificado** que assinou o APK. Se não bater, o app ainda funciona, mas mostra uma barra
com o endereço no topo. Conferir depois do deploy:

```bash
curl -s https://portugues-em-questoes-site.vercel.app/.well-known/assetlinks.json
```

Validador oficial do Google:
`https://digitalassetlinks.googleapis.com/v1/statements:list?source.web.site=https://portugues-em-questoes-site.vercel.app&relation=delegate_permission/common.handle_all_urls`

## A chave de assinatura (IMPORTANTE)

- Arquivo `peq-release.keystore` (PKCS12, RSA 4096, válida até 2056, alias `peq`) e a senha.
- **Não estão no repositório** (o `.gitignore` bloqueia `*.keystore`, `*.jks`, `keystore.properties`).
- **Sem esse arquivo e essa senha não dá para publicar atualização**: o Android recusa instalar por cima um APK
  assinado com outra chave, e quem já instalou teria que desinstalar.
- Guarde em **dois lugares**:
  - num gerenciador de senhas (Bitwarden, 1Password ou Google Password Manager com anexo);
  - num Google Drive pessoal, numa pasta privada que não seja compartilhada.
- A senha fica no gerenciador de senhas, nunca no mesmo arquivo da chave sem proteção.
- Nunca envie a chave por e-mail, WhatsApp ou chat de grupo, e nunca a commite.

## Gerar uma nova versão

Requisitos: JDK 17+ e Android SDK (platform 36, build-tools 36.0.0). O Gradle wrapper (8.14.3) baixa o resto.

1. Em `app/build.gradle`: `versionCode` +1 (obrigatório) e `versionName` (ex.: `1.0.1`).
2. Compile e assine:
   ```bash
   cd android
   export PEQ_KEYSTORE=/caminho/seguro/peq-release.keystore
   export PEQ_KEYSTORE_PASSWORD='(senha do gerenciador)'
   ./gradlew assembleRelease
   ```
3. Confira:
   ```bash
   $ANDROID_HOME/build-tools/36.0.0/apksigner verify --print-certs app/build/outputs/apk/release/app-release.apk
   ```
   O SHA-256 do certificado tem que ser o da tabela acima.
4. Copie para `../downloads/portugues-em-questoes.apk`. O nome fixo mantém o link estável.
5. Em `instalar.html`, atualize versão, tamanho e SHA-256 do APK (`sha256sum downloads/portugues-em-questoes.apk`).
6. Rode `node --test tests/apk.test.mjs`: ele falha se a página e o arquivo não baterem.

Sem `PEQ_KEYSTORE`, o `assembleRelease` gera um APK **sem assinatura** (não instala). É de propósito, para
nunca sair um APK assinado com chave errada.

## Caminho para a Play Store (quando decidir)

1. Conta Google Play Console (taxa única de cadastro; confira o valor atual no site do Google).
2. Gere o `.aab`: `./gradlew bundleRelease` (mesma chave, que vira a chave de upload).
3. Ative **Play App Signing**. O Google passa a assinar com uma chave dele, e o SHA-256 dessa chave
   (Play Console > Integridade do app) **precisa ser adicionado** ao `assetlinks.json`, ao lado do atual. Sem isso,
   a versão da Play mostra a barra do navegador.
4. Ficha da loja, política de privacidade (`/privacidade.html`), classificação de conteúdo e capturas (`/screenshots/`).
5. Contas pessoais novas na Play passam por teste fechado com testadores antes da produção: verifique a regra atual.

## Limites conhecidos

- Precisa do Chrome (ou outro navegador compatível com TWA) atualizado. Sem ele, o app abre em Custom Tab, com barra.
- Instalação fora da loja: o Android pede permissão "instalar apps desconhecidos" e o Play Protect pode avisar.
- Checkout (Kiwify) e login Google abrem com barra mostrando o domínio deles. É esperado e seguro.
