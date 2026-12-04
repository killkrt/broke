# broke — Installazione su Unraid

broke si installa come gli altri container: l'immagine sta in un repository pubblico di Docker Hub, Unraid la scarica con un template. Ha un IP proprio e l'HTTPS lo fa il tuo nginx. Tempo: circa 20 minuti.

Serve: Unraid con Docker attivo, un account Docker Hub, nginx. Chi non vuole un registro può usare lo script del punto 7. Per installarlo su un PC: punti 8 (senza Docker) e 9 (con Docker).

## 1. Rilasciare una versione (dal Mac)

Una volta sola:

1. Su Docker Hub il repository `broke` dev'essere **Public**: se esiste già privato, *Settings → Visibility settings → Make public*. Se non esiste lo crea il primo caricamento.
2. Crea un token *Read & Write* per il Mac (*Account settings → Personal access tokens*).
3. Sul Mac:

   ```bash
   cp deploy/release.env.example deploy/release.env    # e metti la tua immagine: UTENTE/broke
   docker login -u UTENTE                              # password: il token Read & Write
   ```

A ogni rilascio, da `main`:

```bash
deploy/release.sh
```

Carica l'immagine con due nomi: la versione (`2026.12.01-abc1234`) e `latest`.

## 2. Prima installazione (su Unraid)

Dal terminale di Unraid (icona `>_`).

1. Cartelle. Il `chown` è necessario: broke non gira come root. L'immagine è pubblica: su Unraid non serve `docker login`.

   ```bash
   mkdir -p /mnt/user/appdata/broke/{data,backups}
   chown 99:100 /mnt/user/appdata/broke/{data,backups}
   ```

   Se avevi installato con `update.sh`, i dati sono già lì: basta `docker rm -f broke`.

2. Copia `deploy/unraid/my-broke.xml` in `/boot/config/plugins/dockerMan/templates-user/my-broke.xml`.
3. *Docker → Add Container → Template → broke* e compila: **Repository** (`UTENTE/broke:latest`), **Network Type** e **Fixed IP address** (libero, fuori dagli indirizzi del router), **Proxy address** (l'IP di nginx su quella rete). *Apply*.
4. Primo amministratore (chiede la password due volte, almeno 10 caratteri):

   ```bash
   docker exec -it broke node apps/server/src/cli.ts create-user --admin NOME "Nome"
   ```

## 2A. HTTPS con nginx

In nginx, un sito in HTTPS verso broke:

```nginx
client_max_body_size 1g;        # i backup caricati dall'app
location / {
    proxy_pass http://192.168.1.50:8080;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_request_buffering off;
}
```

Con Nginx Proxy Manager: *Proxy Host* con schema `http`, l'IP e la porta 8080, il certificato nella scheda *SSL*. Gli header li mette da solo.

broke crede agli header solo se arrivano da *Proxy address*. L'indirizzo `http://IP:8080` resta raggiungibile dalla rete di casa, senza cifratura: usa quello di nginx.

Dal terminale di Unraid l'IP di broke di solito non risponde (è il comportamento di ipvlan): provalo da un altro computer.

## 2B. iPhone e iPad

broke si mette nella schermata Home e si apre a tutto schermo, anche senza connessione. Non servono App Store né account sviluppatore. Va fatto su ogni dispositivo, una volta.

**Prima:** la VPN attiva (o il Wi-Fi di casa) e l'indirizzo **https** di nginx aperto in Safari senza avvisi sul certificato. Con `http://` l'app si installa ma non funziona senza connessione.

1. Apri l'indirizzo in **Safari** → *Condividi* (il quadrato con la freccia) → **Aggiungi alla schermata Home**.
2. Se compare *Apri come app web*, lascialo acceso. *Aggiungi*.
3. Apri broke dall'icona e **accedi**: l'app non vede l'accesso fatto in Safari.
4. Lasciala aperta una decina di secondi con la connessione attiva: scarica i dati per l'uso senza connessione.

**Senza connessione** (VPN spenta, server spento) l'app mostra gli ultimi dati scaricati e da quando sono; inserire e modificare non è possibile. Torna normale da sola quando il server risponde.

**Aggiornamenti:** dopo un aggiornamento del server l'app avvisa con "È pronta una nuova versione": **Aggiorna**. Altrimenti la prende alla riapertura successiva.

**I dati sul dispositivo** sono quelli dell'ultimo account entrato e si cancellano con *Impostazioni* → **Esci**. iOS può cancellarli da solo se lo spazio manca: basta riaprire l'app con la connessione, al più accedere di nuovo. Se perdi il dispositivo: *Impostazioni* → **Esci dagli altri dispositivi**, e cambia la password.

**Altri utenti:** crea il loro account (*Impostazioni* → *Utenti*), dai loro accesso alla VPN, poi valgono gli stessi passi. Con un certificato pubblico non devono installare altro. Con uno fatto in casa, prima va installato e autorizzato il profilo del certificato (*Impostazioni di iOS → Generali → Info → Attendibilità certificati*).

**Se cambi indirizzo a broke**, l'icona punta ancora a quello vecchio: toglila e aggiungila di nuovo.

## 3. Porta qui i dati che hai sul Mac

1. Sul Mac, in broke: *Impostazioni* → *Backup del server* → **Crea ora** → **Scarica**.
2. Sul server, in broke: *Impostazioni* → **Carica un backup…** → scegli il file → **Ripristina**.
3. Accedi con utente e password che usavi sul Mac. L'amministratore creato al punto 2 non c'è più: il backup sostituisce tutto.

## 4. Aggiornare

1. Sul Mac: `deploy/release.sh`.
2. Su Unraid, scheda *Docker*: "apply update" su broke. Se l'avviso non compare, *Advanced View → force update*.

Il server fa una copia del database prima di aggiornarlo ("Prima di un aggiornamento" nell'elenco dei backup). Il numero di versione è in fondo alle Impostazioni.

**Tornare indietro:** *Edit* sul container e in *Repository* metti la versione precedente al posto di `latest` (`…/broke:2026.11.30-abc1234`; l'elenco è su Docker Hub). Se la nuova aveva già aggiornato il database, la vecchia non lo apre. A container fermo:

```bash
cd /mnt/user/appdata/broke
cp "$(ls backups/broke-upgrade-*.sqlite | tail -1)" data/restore.sqlite && chown 99:100 data/restore.sqlite
```

poi avvia la versione precedente. I movimenti inseriti dopo si perdono, ma il database sostituito resta tra i backup.

## 5. Backup

- Una copia ogni notte dopo le 3: restano gli ultimi 7 giorni e 4 settimane. Se il server era spento, la fa alla riaccensione.
- Le copie contengono i dati di **tutti** gli utenti: tienine una fuori dal server (Impostazioni → Scarica, oppure includi la cartella dei backup nel tuo backup di Unraid). Non copiare il file `data/broke.sqlite` mentre broke è acceso: usa le copie.
- Ripristino dall'app: *Impostazioni* → *Backup del server* → **Ripristina**. I dati attuali vengono messi da parte nell'elenco.
- Ripristino su una macchina nuova, senza passare dall'app:

  ```bash
  cp il-backup.sqlite /mnt/user/appdata/broke/backups/
  docker exec broke node apps/server/src/cli.ts restore /backups/il-backup.sqlite
  docker restart broke
  ```

## 6. Problemi

| Cosa vedi | Cosa fare |
| --- | --- |
| La pagina non si apre (nginx) | `docker ps` mostra `broke` "healthy"? `http://IP:8080` si apre da un altro computer? Se sì, il problema è in nginx. |
| `unauthorized` o `not found` scaricando l'immagine | Il repository su Docker Hub è ancora privato, o *Repository* nel template ha un nome sbagliato. |
| `NETWORK also needs IP and PROXY`, `there is no Docker network` | Le righe di rete in `config.env`: il container in funzione non è stato toccato. |
| La pagina non si apre (Tailscale) | Tailscale è attivo sul dispositivo? `docker ps` mostra `broke` "healthy"? `tailscale serve status` mostra l'indirizzo? |
| `Data directory … is not writable` nei log | `chown 99:100` sulle cartelle di dati e backup, poi riavvia il container. |
| `Permission denied (publickey)` | La chiave non è tra le *Deploy keys* del repository. |
| iPhone: "Server non raggiungibile" | La VPN è attiva? L'indirizzo si apre in Safari? Poi **Riprova** nell'app. |
| iPhone: l'app non si apre senza connessione | È stata aggiunta dall'indirizzo `https`? Aprila una volta con la connessione, aspetta dieci secondi e riprova. |
| iPhone: l'app resta alla versione vecchia | Chiudila del tutto (scorri via la scheda) e riaprila con la connessione, due volte. |
| Password dimenticata da un utente | *Impostazioni* → *Utenti* → **Reimposta password**. |
| Password dimenticata dall'amministratore | `docker exec -it broke node apps/server/src/cli.ts set-password NOME` |
| Cosa sta facendo il server | `docker logs --tail 50 broke` |

## 7. Alternativa: senza registro, con lo script

Compila l'immagine sul server, dal repository GitHub.

**Cartelle e chiave per scaricare il codice** (il repository è privato):

```bash
mkdir -p /mnt/user/appdata/broke/ssh && cd /mnt/user/appdata/broke
ssh-keygen -t ed25519 -N "" -C "unraid-broke" -f ssh/id_ed25519
echo "github.com ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIOMqqnkVzrm0SdG6UOoqKLsabgH5C9okWi0dh2l9GKJl" > ssh/known_hosts
cat ssh/id_ed25519.pub
```

Copia la riga stampata e aggiungila su GitHub: repository `broke` → *Settings* → *Deploy keys* → *Add deploy key*. Lascia **spento** "Allow write access".

**Scarica e avvia** (in `config.env` puoi dare un IP proprio con `NETWORK`, `IP` e `PROXY`):

```bash
cd /mnt/user/appdata/broke
docker run --rm -v "$PWD:/git" -v "$PWD/ssh:/ssh:ro" \
  -e GIT_SSH_COMMAND="ssh -i /ssh/id_ed25519 -o IdentitiesOnly=yes -o UserKnownHostsFile=/ssh/known_hosts" \
  alpine/git clone git@github.com:killkrt/broke.git src
cp src/deploy/unraid/config.env.example config.env
bash src/deploy/unraid/update.sh --no-pull
```

In `config.env` puoi cambiare porta e cartelle. Metti `BACKUPS` su un altro disco o share se puoi: altrimenti le copie stanno accanto ai dati.

**Crea il primo amministratore** (chiede la password due volte, almeno 10 caratteri):

```bash
docker exec -it broke node apps/server/src/cli.ts create-user --admin NOME "Nome"
```

**Aggiornare:**

```bash
bash /mnt/user/appdata/broke/src/deploy/unraid/update.sh
```

Scarica la versione nuova, costruisce l'immagine e sostituisce il container: broke resta fermo pochi secondi. Se la versione nuova cambia il database, prima ne fa una copia ("Prima di un aggiornamento" nell'elenco dei backup). Il numero di versione è in fondo alle Impostazioni.

**Se la nuova versione non parte**, lo script mostra gli ultimi messaggi. Per tornare alla versione precedente:

```bash
bash /mnt/user/appdata/broke/src/deploy/unraid/update.sh --rollback
```

Se la nuova versione aveva già aggiornato il database, la precedente non lo apre. In quel caso usa `--rollback --restore-database`: rimette la copia fatta subito prima dell'aggiornamento. I movimenti inseriti dopo si perdono, ma il database sostituito resta tra i backup.

**HTTPS con Tailscale** (solo senza IP proprio):

1. Nella [console di Tailscale](https://login.tailscale.com/admin/dns), pagina *DNS*: attiva **MagicDNS** e **HTTPS Certificates**.
2. Sul terminale di Unraid:

   ```bash
   tailscale serve --bg --https=8443 http://127.0.0.1:8080
   tailscale serve status
   ```

3. Il secondo comando mostra l'indirizzo, ad esempio `https://tower.nome-rete.ts.net:8443`. È quello da aprire nel browser, e quello da usare anche su iPhone e iPad. La prima apertura può richiedere qualche secondo, per il certificato.

L'impostazione resta dopo un riavvio. Uso la porta 8443 perché la 443 può servire all'interfaccia di Unraid.

**Altri utenti:** dalla console Tailscale, *Machines* → il server → *Share*, e manda il link. Vedranno solo quella macchina. Poi crea il loro account in broke: *Impostazioni* → *Utenti*.

**Senza Tailscale, solo in casa:** in `config.env` metti `BIND=0.0.0.0`, rilancia `update.sh --no-pull` e apri `http://IP-DEL-SERVER:8080`. Il traffico in casa non è cifrato.

## 8. Su un PC, senza Docker

Per chi vuole broke sul proprio computer (per esempio un amico con Windows). Serve [Node.js](https://nodejs.org) 26 o più nuovo, versione LTS.

1. Lui scarica il codice dalla pagina GitHub di broke: *Code* → **Download ZIP** (è la versione di `main`). In alternativa gli prepari tu lo zip: `git archive --format=zip -o ~/Desktop/broke.zip main`.
2. Estrae lo zip (non va aperta direttamente dallo zip) e fa doppio clic su **run-broke.bat**. Se Windows mostra "Windows ha protetto il PC": *Ulteriori informazioni* → **Esegui comunque**.
3. La prima volta installa e prepara tutto (qualche minuto, serve Internet), poi chiede nome utente e password del primo amministratore.
4. Si apre il browser su `http://localhost:3000`. La finestra nera deve restare aperta mentre usa broke: chiudendola si spegne.

I dati stanno in `%LOCALAPPDATA%\broke`, fuori dalla cartella: per aggiornare basta sostituire la cartella con una nuova e fare di nuovo doppio clic. Su Mac e Linux lo stesso script si lancia con `node deploy/local/start.ts` (dati in `~/.broke`).

## 9. Su un PC, con Docker

Per chi ha Docker (Docker Desktop su Windows o Mac) e vuole broke sul proprio computer. Usa l'immagine pubblica di Docker Hub: non serve il codice.

1. In una cartella `broke`, il file [deploy/compose/compose.yaml](../deploy/compose/compose.yaml). Mandalo come allegato: copiato in un messaggio può perdere i rientri.
2. Da un terminale in quella cartella:

   ```bash
   docker compose up -d
   docker compose exec broke node apps/server/src/cli.ts create-user --admin NOME "Nome"
   ```

   Il secondo comando crea il primo amministratore (password due volte, almeno 10 caratteri).
3. Apri `http://localhost:8080`.

**Aggiornare**, dalla stessa cartella: `docker compose pull && docker compose up -d`.

I dati stanno nel volume Docker `broke-data`: non usare `docker compose down -v`, che lo cancella. Password dimenticata: `docker compose exec broke node apps/server/src/cli.ts set-password NOME`. Log: `docker compose logs --tail 50`.

Solo `http` su `localhost`: va bene sul computer, ma su iPhone e iPad l'app non funziona senza connessione (serve l'HTTPS, punto 2A).
