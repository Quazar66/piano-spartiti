# 🎹 Piano Spartiti

Web app installabile (PWA) per studiare il pianoforte partendo da spartiti **MusicXML** (`.musicxml`, `.xml`, `.mxl`)
o da **PDF** (solo lettura).
Solo HTML + JavaScript, nessuna compilazione.

## Funzioni

- **Spartito**: caricamento di file MusicXML/.mxl (OpenSheetMusicDisplay) + esempio *Inno alla gioia* a 2 righe.
- **Scelta delle mani**: entrambe / solo destra / solo sinistra, con opzione “l'app suona l'altra mano”.
- **Ascolto**: esecuzione nota per nota con cursore, note colorate, pianoforte campionato (Salamander via Tone.js,
  con sintetizzatore di riserva), velocità 5–200 %, avanti / indietro / ricomincia.
- **Partenza da un punto qualsiasi**: tocca una nota sullo spartito. In Ascolto, se sta suonando salta lì e prosegue,
  altrimenti si posiziona lì e ▶ parte da quel punto; in Esercizio si riprende da quella nota.
- **Sezione da ripetere** (pulsante 🔁 Sezione): si tocca la prima e l'ultima battuta sullo spartito e la porzione
  viene evidenziata in verde. In Ascolto, a fine sezione la riproduzione si ferma e torna all'inizio della sezione;
  con il pulsante 🔂 Ripeti (ripetizione automatica) riparte invece da capo in loop. Vale anche per il brano intero. In Esercizio, finita la sezione, l'app mostra la
  precisione e propone *Ripeti sezione*, *Sezione successiva* (stesso numero di battute) o *Prosegui il brano*.
- **Ritornelli** (pulsante ↩️ Ritornelli, compare solo se lo spartito ne ha): segni di ritornello, finali di 1ª/2ª volta,
  D.C., D.S., Fine e Coda vengono eseguiti nell'ordine giusto, sia in Ascolto sia in Esercizio. Se lo spartito non indica
  il punto "To Coda", dopo il D.C./D.S. il brano prosegue fino in fondo. Disattivando il pulsante si legge lo spartito in modo lineare.
- **Metronomo** (🥁): una battuta di attacco prima di partire e poi il clic su ogni tempo (accento sul primo), alla velocità scelta.
- **Velocità progressiva** (📈, con una sezione selezionata): in Esercizio, se la sezione riesce con almeno il 90% di precisione
  la velocità sale del 5%; in Ascolto con 🔂 Ripeti sale del 5% a ogni giro, fino al 100%.
- **Libreria dei brani** (📚 Libreria, e "Brani recenti" nella schermata iniziale): ogni spartito aperto resta salvato
  nel browser con velocità, sezione, scelta delle mani e storico degli esercizi (ultimo e miglior risultato, andamento).
  Riaprendolo si riprende da dove si era rimasti. Con **💾 Salva copia** si scarica un file con tutta la libreria,
  che si può **📥 Ripristinare** su un altro dispositivo o browser.
- **🎼 Armonia** (studio dell'armonia): l'app riconosce dalle note scritte l'accordo di ogni battuta (o di ogni
  parte di battuta, se cambia) e lo scrive sopra lo spartito in notazione italiana (Do, Rem, Sol7/Si…).
  Il pannello spiega il nome completo (maggiore, minore, diminuito, aumentato, sospeso, settima di dominante,
  settima maggiore, minore settima, semidiminuito, settima diminuita, sesta, nona…), il **rivolto** (stato
  fondamentale, primo/secondo/terzo rivolto o basso estraneo), le note dell'accordo con la loro funzione
  (fondamentale, terza, quinta, settima…), **come è suonato** in quel punto (note di ogni mano, insieme o
  arpeggiato) e le note estranee (passaggio, volta). ◀ ▶ passano da un accordo all'altro, 🔊 lo fa ascoltare.
  Accanto alla sigla c'è il **grado** nella tonalità (dall'armatura; maggiore o relativa minore dedotta dagli
  accordi): numeri romani con la cifratura del rivolto (I, vi6, V7, V6/5, ii4/3…), la funzione (tonica,
  sottodominante, dominante, sottotonica…), le **dominanti secondarie** (V7/IV, V/V…) e la **sesta napoletana**
  (♭II6); gli accordi con note fuori tonalità sono segnalati come prestito o modulazione.
  È un'analisi automatica: nei passaggi ambigui (poche note, melodia sola) va presa come suggerimento.
- **🏠 Inizio**: torna alla schermata iniziale (aprire o convertire un altro spartito) senza perdere il brano:
  con **▶ Torna a…** si riprende dal punto in cui eri.
- **Schermo sempre acceso** mentre uno spartito è aperto (quando il browser lo consente).
- **Esercizio a tempo** (⏱ A tempo, in Esercizio): premi ▶, dopo una battuta di attacco lo spartito scorre alla velocità
  scelta e tu suoni insieme. Verde = nota giusta e a tempo, arancione = fuori tempo (in anticipo, in ritardo o, con il
  pianoforte MIDI, tenuta meno di metà del suo valore), rosso = sbagliata o mancata. Con 🥁 si sente anche il metronomo.
- **Diteggiatura modificabile**: nella striscia delle note sopra la tastiera tocca una nota e scegli il dito (1–5);
  la scelta resta salvata con il brano (cerchietto viola) e si può riportare alla diteggiatura automatica.
- **🎚️ Suono**: volume separato per mano destra e mano sinistra/accordi (anche muto), **trasposizione** di mezzo tono in
  mezzo tono (spartito, armatura, sigle, tastiera e suono; salvata con il brano) e, nell'ascolto, **dinamiche**
  (pp…ff, crescendo/diminuendo), accenti, staccato e **pedale** di risonanza scritti nello spartito. Accanto ai controlli
  compaiono la dinamica in corso e l'indicatore *Ped.*
  Toccando di nuovo il pulsante (✕) si torna al brano intero.
- **Esercizio con accordi**: se in un accordo si sbaglia anche una sola nota, l'accordo va rifatto per intero
  (tutte le note), finché non è giusto.
- **Tastiera** sotto lo spartito: blu = mano destra, arancione = mano sinistra, grigio = suonata dall'app; nomi Do‑Re‑Mi.
- **Mani del pianista** (pulsante 👐 Pianista, vista 2D): sulla tastiera sono disegnate le due mani, ricavate
  dall'illustrazione `img/mano.webp` (la sinistra è la stessa immagine specchiata) e scomposte in dorso e dita.
  Il dito indicato dalla diteggiatura si appoggia sul tasto da suonare mantenendo le proporzioni: le dita lunghe
  arrivano più in alto sul tasto, pollice e mignolo restano più in basso; le altre dita restano in posizione naturale.
  A ogni nuova pressione (anche quando la stessa nota si ripete) il dito scende brevemente e il tasto si abbassa.
- **Vista 3D** (pulsante 🧊 3D, attiva di default): pianoforte tridimensionale con due mani 3D articolate
  che premono i tasti con la diteggiatura calcolata; la telecamera segue le mani. Se il dispositivo non supporta
  WebGL l'app torna automaticamente alla tastiera 2D.
  A ogni nuova nota (anche ripetuta) il dito si alza e si ritrae, poi ricade sul tasto, che risale e si riabbassa con un breve lampo. Si può toccare anche la tastiera 3D.
- **Sigle degli accordi** (pulsante 🎸 Accordi): negli spartiti con le sigle sopra il pentagramma (es. *Am7*, *E7(#5)*,
  *Bm7(b5)*, *C²*, *Sol7/Si*, *Mim7*), sia come sigle MusicXML sia come testo, in notazione anglosassone o italiana,
  gli accordi vengono tradotti in note e suonati dalla mano sinistra (posizione stretta, tenuti fino alla sigla successiva),
  con tasti, mani e diteggiatura.
  Le sigle anglosassoni sono affiancate dal nome italiano (Am7 → Lam7, G7/B → Sol7/Si) nello spartito,
  nel pannello delle dita e nel riquadro dell'accordo in corso sopra la tastiera. Attivi di default se lo spartito ha un solo pentagramma.
- **Diteggiatura automatica** (dita 1–5) per note e accordi, calcolata con un modello a costi in stile Parncutt
  (programmazione dinamica sulle distanze tra coppie di dita); mostrata sui tasti e nel pannello “MD / MS”.
- **Ingressi**: pianoforte digitale via **Web MIDI** (avviso quando lo colleghi), **microfono** (una nota alla volta),
  **tocco** sui tasti a schermo. Sul PC anche la tastiera del computer: `A W S E D F T G Y H U J K` = Do4…Do5, `Spazio` = play, `←` `→` = nota precedente/successiva, `Home` = dall'inizio.
- **Esercizio**: l'app aspetta la nota/accordo giusto; se sbagli te lo ripropone (tasto evidenziato e suono
  di riferimento) finché non lo suoni correttamente, poi passa al successivo. Verde = giusto al primo colpo,
  rosso = giusto dopo uno o più errori; statistiche di precisione.
- **PDF**: apertura di spartiti PDF in sola lettura (pagine a schermo, ▲/▼ per girare pagina, zoom A−/A+),
  con tastiera, pianoforte MIDI e microfono utilizzabili per suonare liberamente. Ascolto, diteggiatura ed esercizio
  richiedono MusicXML: il pulsante **🔄 Converti in MusicXML** guida la conversione (Audiveris, gratuito e open source) e riapre il file convertito (vedi sotto).
- **Offline**: dopo la prima apertura funziona anche senza rete.

## Prova in locale

```powershell
cd C:\progetti\piano-spartiti
```

```powershell
python -m http.server 8080
```

Apri <http://localhost:8080>. Per provarla dal tablet sulla stessa rete Wi‑Fi usa `http://IP-DEL-PC:8080`
(l'IP si trova con `ipconfig`): così però microfono, MIDI e installazione **non** funzionano, perché i browser li
consentono solo su `https://` o `localhost`. Per l'uso vero sul tablet pubblicala come sotto.

## Pubblicazione (HTTPS gratuito)

### Opzione A – Netlify Drop (la più semplice, 2 minuti)

1. Vai su <https://app.netlify.com/drop> e accedi (anche con Google/GitHub).
2. Trascina **la cartella `piano-spartiti`** nella pagina.
3. Netlify ti dà un indirizzo tipo `https://nome-casuale.netlify.app` (lo puoi rinominare in *Site settings → Change site name*).
4. Per aggiornare: *Deploys* → trascina di nuovo la cartella.

### Opzione B – GitHub Pages

1. Crea un repository su GitHub (es. `piano-spartiti`) e carica il contenuto della cartella
   (dal sito: *Add file → Upload files*, oppure con git:
   `git init`, `git add .`, `git commit -m "Piano Spartiti"`, `git remote add origin …`, `git push -u origin main`).
2. Nel repository: *Settings → Pages → Build and deployment → Source: Deploy from a branch*, ramo `main`, cartella `/ (root)`.
3. Dopo un minuto l'app è su `https://TUO-UTENTE.github.io/piano-spartiti/`.

Tutti i percorsi sono relativi, quindi funziona anche in una sottocartella come quella di GitHub Pages.

## Installazione sul tablet / telefono

- **Android (Chrome)**: apri l'indirizzo → menu ⋮ → **Installa app** (o “Aggiungi a schermata Home”).
- **iPad / iPhone (Safari)**: apri l'indirizzo → pulsante Condividi → **Aggiungi alla schermata Home**.

La prima volta apri l'app con la connessione attiva e premi play una volta: librerie e suoni del pianoforte vengono
salvati e poi funziona anche offline.

## Da PDF a MusicXML

Un PDF è solo un'immagine: per suonarlo, calcolare la diteggiatura ed esercitarsi l'app deve conoscere le note.
Il riconoscimento automatico (OMR) dentro il browser non è affidabile, quindi conviene convertire il PDF una volta:

- **Audiveris** (gratuito, open source, Windows/Mac/Linux, senza account): installa l'ultima versione da
  https://github.com/Audiveris/audiveris/releases/latest, trascina il PDF nella finestra (o *File → Input*) →
  *Book → Transcribe book* → *Book → Export book* (`.mxl` nella cartella del PDF).
- **MuseScore Studio** (gratuito) serve per correggere il `.mxl` prima di studiare. Il suo *Importa PDF* passa da
  musescore.com, che ora chiede un abbonamento (prova "gratuita" con carta che poi si rinnova): evitarlo.
- **Tablet**: app come PlayScore 2 o Newzik esportano MusicXML da PDF o foto (spesso a pagamento).

Poi apri il file `.mxl`/`.musicxml` con 📂 Apri.

## Collegare il pianoforte

- **Android / PC / Mac con Chrome o Edge**: collega il pianoforte digitale con cavo USB (su tablet serve un adattatore
  USB‑OTG/USB‑C). Compare l'avviso “Pianoforte collegato”. Il browser può chiedere il permesso per i dispositivi MIDI.
- **iPad / iPhone**: Safari non supporta Web MIDI → usa il 🎤 **microfono** (meglio con le cuffie, così l'app non
  sente il proprio accompagnamento) o i tasti a schermo.
- Il microfono riconosce **una nota alla volta**: negli accordi basta una nota giusta, e una nota in un'ottava diversa
  viene accettata.

## Struttura

```
index.html              interfaccia
css/style.css           stile (telefono e tablet)
js/app.js               logica: caricamento, ascolto, esercizio, controlli
js/score.js             estrazione delle note dallo spartito (cursore OSMD)
js/fingering.js         diteggiatura automatica (modello Parncutt + Viterbi)
js/keyboard.js          tastiera disegnata
js/hands.js             mani del pianista sulla tastiera
js/chords.js            sigle degli accordi → note
js/piano3d.js           pianoforte e mani in 3D (Three.js)
js/vendor/              Three.js r170 + GLTFLoader (licenza MIT, vedi LICENSE-three.txt)
models/                 modelli 3D delle mani (WebXR Input Profiles, licenza MIT, vedi LICENSE-hands.md)
js/audio.js             suono (Tone.js + Salamander, sintetizzatore di riserva)
js/input.js             Web MIDI e riconoscimento dal microfono
js/pdf.js               visualizzazione PDF (pdf.js)
manifest.webmanifest    dati della PWA
sw.js                   service worker (cache offline)
icons/                  icone
esempi/                 spartito di esempio
```

Spartiti MusicXML: esportali da MuseScore (*File → Esporta → MusicXML*), Finale, Sibelius, Dorico, o scaricali
da musescore.com / IMSLP.
