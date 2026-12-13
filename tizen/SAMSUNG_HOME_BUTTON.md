# Suporte experimental ao botão Home da Samsung (`samsung_home_button`)

Guia técnico, compilação no Windows, instalação via SDB, testes manuais e rollback para **Samsung The Frame 55" 2024 (`QN55LS03D`, plataforma `T-PTMDUABC`, firmware informado `1722.1`, sufixo `BT-S`)**.

---

## 1. Diagnóstico técnico: como o Tizen trata o botão HOME

1. **Tecla reservada pelo sistema operacional:** No Samsung Tizen TV, o botão físico **HOME** do controle remoto é reservado exclusivamente pelo sistema operacional para abrir o **Samsung Smart Hub**. A API oficial `tizen.tvinputdevice.registerKey()` rejeita ou não expõe o registro dessa tecla para aplicações web de terceiros.
2. **Sem API oficial de launcher padrão (TV de consumo):** Ao contrário do Android TV / Google TV (`CATEGORY_HOME` / `android.app.role.HOME`), o Tizen de consumo não possui API pública para registrar um aplicativo de terceiros como launcher padrão do sistema.
3. **Sem autostart `on-boot` com certificado comum:** Um Tizen Web Service configurado com `on-boot` exige certificado distribuidor de nível **Partner** (aprovado pela Samsung e vinculado ao DUID), não estando disponível para certificados **Public** / **Developer** comuns.
4. **Mecanismo suportado e reversível utilizado neste fork:**
   - **Inicialização da TV:** O usuário ativa **Autorun Last App** (Executar último app automaticamente) em *Configurações → Geral e Privacidade → Opções de Tela Inicial* (ou fixa o Free My TV como primeiro item na barra do Smart Hub).
   - **Execução em segundo plano enquanto outro app está aberto:** Quando compilado com `samsung_home_button=true`, `tizen/build.py` injeta no `config.xml`:
     - `background-support="enable"` (permite que o processo web continue ativo em segundo plano após abrir Globoplay, Netflix, YouTube ou Prime Video);
     - `<tizen:app-control><tizen:src name="index.html" reload="disable"/><tizen:operation name="http://tizen.org/appcontrol/operation/default"/></tizen:app-control>` (faz a reabertura trazer a janela existente de volta à frente em ~0,8 s sem recarregar a página).
   - **Detecção dupla de retorno ao Smart Hub (`web/samsung-home.js`):**
     1. Consulta o servidor local da TV (`GET http://127.0.0.1:8001/api/v2/applications/<hub_id>`) usando o ID numérico do Smart Hub (com fallback multi-ID para variantes regionais/store, como Globoplay, Netflix, Prime Video e YouTube). Exige **duas confirmações consecutivas** (`visible: false`), a segunda disparada imediatamente no callback XHR (~30 ms), evitando falsos positivos durante o streaming.
     2. Monitora o início de `com.samsung.tv.homeupdateview` via `tizen.application.getAppsContext()`, cobrindo apps para os quais a porta 8001 continua reportando `visible: true` ou nunca reporta visibilidade.
   - **Limitação inerente:** O Smart Hub aparece brevemente (~0,5–1 s) antes de o Free My TV retornar à frente. Isso **não** é uma interceptação prévia do sinal de hardware do botão HOME, e não distingue HOME de outras ações que tiram o foco do app aberto pelo Free My TV (ex.: troca de entrada HDMI ou abertura de outro app por voz/celular). Pressionar HOME **enquanto já está no Free My TV** continua abrindo o Smart Hub normalmente (fallback garantido).

---

## 2. Matriz de compatibilidade (`QN55LS03D` / `T-PTMDUABC` / `1722.1`)

| Capacidade / Comportamento | Status | Observação |
|---|---|---|
| Compilação `.wgt` preservando ID `FreeMyTVio.FreeMyTV` e manifest condicional | **Confirmada** | Validado por `tests/TizenBuildTest.py` e `tizen/build.py`. |
| Mecanismo `watchBack` (`port 8001` + `homeupdateview` + `reload="disable"`) | **Confirmada** (em Tizen 9 / modelos 2024) | Confirmado no histórico do projeto em TVs 2024 Tizen 9 (`QN55S90D`, `QN85CD`, `QA75Q60D`) e 2023 (`QN55Q60C`). |
| Compatibilidade na `QN55LS03D` (`T-PTMDUABC`, firmware `1722.1` `BT-S`) | **Provável** | Mesma arquitetura 2024 (`T-PTMDUABC`) das TVs testadas; depende de assinatura Samsung com DUID da TV e teste físico no firmware `1722.1`. |
| Interação com **Art Mode** (Modo Arte da The Frame) e Smart Hub IDs exatos da TV | **Não testada** | Pode exigir verificação dos `app_id` locais via `0 vd_applist` e teste presencial na TV. |
| Interceptar fisicamente o botão HOME antes de o Smart Hub abrir | **Tecnicamente impossível** | Bloqueado em nível de SO pelo Tizen para apps comuns sem root/Partner/modificação externa. |
| Registrar como launcher padrão ou serviço `on-boot` com certificado Public | **Tecnicamente impossível** | Exige certificado Partner aprovado pela Samsung ou ferramentas externas de modificação (fora do escopo seguro). |

---

## 3. Segurança, estabilidade e proteção anti-loop

O módulo isolado [`web/samsung-home.js`](samsung-home.js) inclui:

- **Opt-in experimental:** Vem **desabilitado por padrão** (`samsung_home_button=false` em `config.example.properties`). O arquivo base [`tizen/config.xml`](config.xml) não é alterado permanentemente.
- **Modo repouso (`resting()` em `web/home.js`):** Enquanto outro app está em primeiro plano (`document.hidden`), o Free My TV pausa atualizações de clima, cotações, picks, relógio e protetor de tela, evitando consumo desnecessário de CPU e rede.
- **Cooldown (`1500 ms`):** Impede chamadas repetidas de `comeBack()` durante transições rápidas.
- **Circuit breaker anti-loop (`MAX_RETURNS_IN_WINDOW = 3` em `15000 ms`):** Se ocorrerem 3 retornos em menos de 15 segundos, a vigilância é suspensa por 15 segundos (`loop-guard`), evitando loops infinitos de abertura/fechamento.
- **Parada imediata ao voltar por `BACK`:** Ao detectar `visibilitychange` com retorno à tela do Free My TV, a vigilância é encerrada imediatamente.
- **Modo `samsung_home_lock=true` (opcional, junto com `samsung_hub_shortcut=true`):**
  - **Botão `HOME` dentro do próprio Free My TV:** `onHidden()` chama `comeBack('home-from-self')` imediatamente (sem `setTimeout`, evitando o *throttling* de timers em segundo plano do Chromium) e exibe o aviso em vidro (`#toast`): *«Para sair do Free My TV, use o botão Smart Hub na gaveta (↓)»*. *(O Smart Hub ainda pode piscar rapidamente, pois a tecla física HOME é capturada primeiro pelo Tizen OS.)*
  - **Botão `BACK` na tela principal do Free My TV:** `TV.back()` intercepta a saída **antes** de chamar `.hide()` (zero piscada no Smart Hub) e exibe o mesmo aviso em vidro. Dentro de subtelas do Free My TV e dentro de aplicativos externos (Netflix, YouTube, Globoplay, Prime Video), o `BACK` continua funcionando normalmente.
  - **Saída intencional:** clicar em **Smart Hub** na gaveta inferior (`↓` → **Atalhos** → último botão à direita), abrir **Configurações da TV**, trocar para **TV ao vivo / HDMI** ou desativar *Home Settings → Botão Home → Tela inicial da TV* libera a saída imediatamente sem puxar de volta.
- **Apps ocultos da interface (`web/hidden-apps.js`):** oculta na camada de apresentação `E-manual`, `Gaming HUB` (`com.samsung.tv.gaminghub`), `TVDeviceCare`, `2022.SmartTV.Pontus` / `2022.SmartTV.Prontus TVS Lite APP` e `gsl-chrome-app`, mantendo todos instalados e acessíveis pelo sistema Samsung.
- **Fallback de launcher e logs:** Se `launchAppControl` falhar, tenta `tizen.application.launch(self)`; se ambos falharem, registra `comeback-failed` sem lançar exceções ou entrar em loop. Logs recentes podem ser inspecionados via `TV.homeButtonDiagnostics()`.

---

## 4. Configuração para ativar o recurso

1. Na raiz do repositório (`free-my-tv`), crie `config.properties` a partir de `config.example.properties` (ou execute `python tizen/build.py` uma vez para criá-lo automaticamente).
2. Edite `config.properties` e configure:

```properties
tmdb_region=BR
latitude=-23.5505
longitude=-46.6333
city=Sao Paulo
language=pt
currency=BRL
samsung_home_button=true
samsung_hub_shortcut=true
samsung_home_lock=true
```

> **Nota:** `tmdb_key` é opcional no arquivo (pode ser digitada depois na própria TV em *Home Settings → TMDB key*). Nunca faça commit de `config.properties` nem de certificados/senhas.

---

## 5. Compilação e assinatura no Windows

TVs Samsung 2024 (`QN55LS03D`, Tizen 7+) exigem que o pacote `.wgt` seja assinado com um **certificado Samsung** vinculado ao **DUID** da TV.

### Pré-requisitos no Windows
1. **Python 3** (`python --version`).
2. **JDK 17+** instalado e no `PATH` (`java -version`).
3. **Tizen Studio CLI** (ou pacote CLI oficial da Samsung): `tizen.bat` em `%USERPROFILE%\tizen-studio\tools\ide\bin\tizen.bat` (ou defina a variável `TIZEN_STUDIO`).

### Ambiente já configurado nesta máquina Windows (perfil `free-my-tv-2`)

Nesta máquina, o **Tizen Studio CLI**, o **Certificate Manager** (com **Samsung Certificate Extension**) e o perfil Samsung **`free-my-tv-2`** já estão instalados e registrados em `C:\tizen-studio-data\profile\profiles.xml` (apontando para `%USERPROFILE%\SamsungCertificate\free-my-tv-2\`).

Para recompilar, assinar e instalar futuras alterações sem refazer o certificado:

```powershell
# 1. Feche o TizenBrew Installer (se estiver aberto) e libere a porta SDB 26101:
C:\tizen-studio\tools\sdb.exe disconnect <IP_DA_TV>:26101

# 2. Compile e assine com o perfil já configurado:
cd c:\Projetos\free-my-tv
python tizen/build.py --sign free-my-tv-2

# 3. Instale na TV (use --uninstall antes caso esteja trocando de certificado):
python tizen/install.py <IP_DA_TV>
```

> **Diagnóstico rápido se `--sign free-my-tv-2` falhar no futuro:** execute `C:\tizen-studio\tools\ide\bin\tizen.bat security-profiles list` e confirme que `free-my-tv-2` aparece ativo em `C:\tizen-studio-data\profile\profiles.xml`. Nunca compartilhe ou faça commit de `.p12`, `.pwd`, `profiles.xml`, `config.properties` ou do DUID da TV.

### Passo a passo de certificado e build (caso precise configurar em outro PC)
1. **Ative o Developer Mode na `QN55LS03D`:**
   - Abra **Apps** na TV → navegue até **Configurações de App** (ícone de engrenagem no Apps) → digite **`1 2 3 4 5`** no controle remoto.
   - Ative **Developer mode**, informe o IP do seu PC Windows em **Host PC IP** e reinicie a TV.
2. **Crie o perfil de certificado Samsung** (via Tizen Studio Certificate Manager no Windows):
   - Selecione **Samsung** (não Tizen) → entre com sua conta Samsung → adicione o **DUID** da `QN55LS03D` (obtido conectando o Device Manager / `sdb connect <IP_DA_TV>` ou via `python tizen/install.py <IP_DA_TV>`).
   - Salve o perfil (ex.: `SamsungTheFrame`).
3. **Compile e assine o pacote no PowerShell (na pasta do repositório):**

```powershell
python tizen/build.py --sign SamsungTheFrame
```

Saída esperada:
```text
Built FreeMyTV-tizen.wgt (FreeMyTVio.FreeMyTV 2.0.0, ... KB, signed with "SamsungTheFrame")
With samsung_home_button: the app keeps running behind the apps it opens (Home Settings > Home button).
```

> **Sem Tizen Studio instalado?** `python tizen/build.py` ainda gera o `FreeMyTV-tizen.wgt` sem assinatura para validação local, mas a TV recusará pacotes não assinados.

---

## 6. Instalação via SDB (Windows)

O script `tizen/install.py` implementa o protocolo SDB (porta `26101`) diretamente em Python — **não** exige o binário `sdb.exe` do Tizen Studio:

```powershell
python tizen/install.py <IP_DA_TV>
```

Caso prefira usar as ferramentas oficiais da Samsung (`sdb` e `tizen`):

```powershell
sdb connect <IP_DA_TV>
sdb devices
tizen install -n FreeMyTV-tizen.wgt -t <SERIAL_DO_SDB_DEVICES>
tizen run -p FreeMyTVio.FreeMyTV -t <SERIAL_DO_SDB_DEVICES>
```

> **Importante:** Se o Free My TV já estiver instalado na TV (por exemplo, via TizenBrew ou outra assinatura), o update com outro certificado falhará (`different certificate`). Desinstale antes:
> ```powershell
> python tizen/install.py <IP_DA_TV> --uninstall
> python tizen/install.py <IP_DA_TV>
> ```

---

## 7. Procedimento de testes manuais na `QN55LS03D`

Antes de iniciar, opcionalmente colete os IDs reais do Smart Hub na sua TV e abra o Web Inspector via SDB (se tiver `sdb.exe`):

```powershell
sdb connect <IP_DA_TV>
sdb shell 0 vd_applist
sdb shell 0 debug FreeMyTVio.FreeMyTV 300
```
No console do Web Inspector (`http://<IP_DA_TV>:<porta>`), você pode inspecionar a qualquer momento:
```javascript
TV.homeButtonDiagnostics()
```

### Roteiro de validação na TV

1. **Inicialização normal:**
   - Abra o Free My TV. Confirme que *Home Settings → Home button* exibe `Free My TV` e que o aplicativo abre normalmente sem travamentos.
2. **Inicialização automática (Autorun):**
   - Na TV, ative *Configurações → Geral e Privacidade → Opções de Tela Inicial → Executar último app automaticamente* (Autorun Last App).
   - Com o Free My TV aberto, desligue a TV (standby) e ligue novamente; verifique se ela retorna ao Free My TV (ou, em Art Mode, se o comportamento não conflita com a galeria de arte).
3. **Abertura de aplicativos externos e retorno pelo botão HOME:**
   - A partir da estante (shelf) do Free My TV, abra sucessivamente:
     - **Globoplay** (`org.tizen.globoplayapp`)
     - **Netflix** (`org.tizen.netflix-app` / `RN1MCdNq8t.Netflix`)
     - **YouTube** (`9Ur5IzDKqV.TizenYouTube`)
     - **Prime Video** (`org.tizen.primevideo` / `evKhCgZelL.AmazonIgnitionLauncher2`)
   - Dentro de cada app (aguarde 3–5 s após carregar o vídeo/tela inicial), pressione **HOME**.
   - **Esperado:** O Smart Hub aparece brevemente e o Free My TV volta para a frente automaticamente.
   - **Se algum app específico não retornar:** Verifique `0 vd_applist` para confirmar o `app_id` numérico dele na `QN55LS03D` (`HUB_IDS` em `web/samsung-home.js`).
4. **Botão HOME dentro do próprio Free My TV:**
   - Na tela do Free My TV, pressione **HOME**.
   - **Esperado:** O Smart Hub da Samsung abre e **permanece aberto** (não volta sozinho para o Free My TV).
5. **Botão BACK dentro dos apps:**
   - Abra Netflix ou YouTube pelo Free My TV e pressione **BACK** para navegar entre menus e voltar até a tela inicial do app; confirme que o **BACK** funciona normalmente dentro do app.
   - Pressione **BACK** até sair completamente do app para o Free My TV; verifique em `TV.homeButtonDiagnostics()` que `watching` voltou para `false`.
6. **Pressionamento repetido do botão HOME (teste anti-loop):**
   - Pressione **HOME** repetidamente durante a transição de retorno; confirme que o Free My TV não entra em loop infinito de abrir/fechar. Caso dispare 3 vezes em menos de 15 s, o *loop guard* suspende a vigilância por 15 s (`loop-guard` nos logs).
7. **Desativação rápida pela interface:**
   - Em *Home Settings → Home button*, mude para **TV home screen**; abra o YouTube e pressione **HOME** → o Smart Hub deve permanecer aberto.

---

## 8. Procedimento de rollback para a versão original

Você tem três níveis de reversão segura:

1. **Desativação imediata na TV (sem computador):**
   - Abra *Free My TV → Home Settings → Home button* e selecione **TV home screen** (tela inicial da TV). A vigilância e todas as requisições à porta `8001` cessam imediatamente.
2. **Retorno ao pacote original (sem `background-support="enable"`):**
   - Edite `config.properties` e defina `samsung_home_button=false` (ou remova a linha).
   - Recompile e reinstale com o mesmo certificado:
     ```powershell
     python tizen/build.py --sign <PERFIL_SAMSUNG>
     python tizen/install.py <IP_DA_TV>
     ```
   - *(Se necessário por alteração de manifest em alguma TV, desinstale antes com `--uninstall`.)*
3. **Remoção completa do aplicativo:**
   ```powershell
   python tizen/install.py <IP_DA_TV> --uninstall
   ```
   Ou diretamente na TV: **Apps → Configurações (engrenagem) → Free My TV → Excluir**.
