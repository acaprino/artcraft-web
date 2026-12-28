# Editor web e strumenti per l’AI

L’anteprima continua a usare il Web Worker. Per modificare un documento, l’app monta l’editor ufficiale in un iframe sulla stessa origine. Le modifiche manuali e quelle dell’agente sono visibili nello stesso documento. Il pacchetto non include un modello AI.

## Incorporare WordCraft

1. Installa il pacchetto `@artcraft-web/wordcraft` dalla release che include il percorso `/editor`.
2. Durante il deploy, esegui `node node_modules/@artcraft-web/wordcraft/install-editor.mjs public/editors/wordcraft` con Node 24, `unzip` su Linux e macOS o `tar` su Windows. L’installer verifica lo SHA-256 dello ZIP ufficiale. Riutilizza la stessa installazione solo se integra. Per cambiare versione scegli una nuova cartella.
3. Servi la cartella completa da `/editors/wordcraft/` su HTTPS o localhost. Mantieni licenze e avvisi del pacchetto e dell’editor. Usa `application/wasm` per i file WASM. Serve un browser recente con WebGL2 o WebGPU e `Uint8Array.toBase64`.
4. Assegna un’altezza al contenitore e passa un `File` locale.

```html
<input id="file" type="file" accept=".docx">
<div id="editor" style="height: 75vh"></div>
```

```js
import { openEditor } from '@artcraft-web/wordcraft/editor'

const host = document.querySelector('#editor')
const file = document.querySelector('#file').files[0] // dopo la scelta del file
const session = await openEditor(host, file, { mode: 'agent' })
console.log(session.warnings)

// L’app fornisce queste definizioni al suo agente.
const tools = session.agent.tools

// Esempio di chiamata autorizzata dall’app.
const result = await session.agent.call('replace_text', {
  find: 'entro il 15 maggio',
  replacement: 'entro il 22 maggio',
})
console.log(result.replaced)
```

Per la sola modifica manuale ometti `mode`. L’opzione `url` permette di scegliere un altro percorso locale per `index.html`. Il contenitore deve essere già nella pagina. Passa `signal` per annullare il caricamento o chiudere la sessione.

## Collegare un agente

`tools` è una lista di oggetti `{name, description, inputSchema}`. L’app sceglie quali fornire al modello, autorizza ogni chiamata e attende `session.agent.call(name, args)` prima di passare alla successiva. Solo l’app decide quali risultati, compreso il testo del documento, inviare al modello. Tieni le chiavi sul server e tratta il contenuto dei file come dati non attendibili.

| File | Strumenti disponibili |
| --- | --- |
| DOCX | `read_document` legge il corpo. `replace_text({find, replacement})` sostituisce tutte le corrispondenze letterali, distinguendo le maiuscole, anche nelle note, nelle caselle di testo e nelle intestazioni e nei piè di pagina. Limite di 256 caratteri per sostituzione. `insert_text({text})` scrive al cursore o sostituisce la selezione. |
| XLSX | `read_cell({cell})` e `set_cell({cell, text})` agiscono sul foglio attivo. Usa indirizzi come `A1`. Il motore interpreta numeri e date. Lo strumento rifiuta input che iniziano con `=`, `+`, `-` o `@`. |
| PPTX | `read_document` legge titoli e note. `set_notes({slide, text})` modifica le note della diapositiva, a partire da 1. |
| PDF | `read_document` legge numero di pagine e pagina attiva. `insert_blank_page` aggiunge una pagina dopo quella corrente o la selezione. |

Nella demo seleziona **Editor con agente**, apri un DOCX e prova **Sostituisci tutto**. La demo usa direttamente lo strumento. Puoi provare altre chiamate dalla console con `window.artcraftAgent`.

## Salvare e chiudere

- `await session.undo()` annulla l’ultima modifica, anche se manuale. Un timeout può lasciare l’esito incerto. Controlla il documento e salvalo dall’editor prima di riaprirlo.
- `const copy = await session.save()` restituisce un nuovo `File`. Verifica e conserva la copia prima di chiamare `session.close()`. Il file originale resta intatto.
- I salvataggi avviati dalla barra dell’editor scaricano il file. Per gestirli nell’app, passa `onSave(file, {saveAs})` e segnala eventuali errori di archiviazione. `onDirty(boolean)` riflette lo stato dell’editor. PdfCraft può azzerarlo prima che l’app abbia archiviato la copia.
- Usa un editor per file. Conferma le modifiche in corso, ad esempio in una cella o in una bozza di commento, prima di esportare. Sono supportati file fino a 100 MiB, senza password. Conserva l’originale, soprattutto con documenti complessi. Font, oggetti incorporati e proprietà non supportate dal motore possono cambiare dopo il salvataggio.
