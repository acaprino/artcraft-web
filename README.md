# artcraft-web

**artcraft-web è la parte web di ArtCraft.** Permette di incorporare anteprime ed editor di documenti nelle applicazioni web. L’anteprima è in sola lettura.

| Motore originale | Formati | Pacchetto web |
| --- | --- | --- |
| [PdfCraft](https://github.com/storytold/pdfcraft) | PDF | `@artcraft-web/pdfcraft` |
| [WordCraft](https://github.com/storytold/wordcraft) | DOCX | `@artcraft-web/wordcraft` |
| [GridCraft](https://github.com/storytold/gridcraft) | XLSX, XLSM | `@artcraft-web/gridcraft` |
| [DeckCraft](https://github.com/storytold/deckcraft) | PPTX, PPTM | `@artcraft-web/deckcraft` |

Scarica il pacchetto dalla [pagina delle release](https://github.com/acaprino/artcraft-web/releases/latest). La [demo](demo/) mostra come usare un Web Worker per documento e ottenere il PNG e il testo selezionabile di ogni pagina.

Con l’[editor opzionale](demo/editor.md) puoi modificare DOCX, XLSX, PPTX e PDF nella pagina, anche tramite un agente AI collegato dalla tua app, e salvare una copia. XLSM e PPTM restano in sola anteprima.

I font disponibili e i contenuti supportati possono influire sull’anteprima. Dopo il rendering, consulta `JSON.parse(doc.metadata()).warnings` per gli avvisi del motore.

## Licenza

Come i motori originali, il codice è disponibile a scelta sotto [MIT](LICENSE-MIT) o [Apache 2.0](LICENSE-APACHE). I font e gli altri componenti di terze parti mantengono le proprie licenze, incluse nei pacchetti.
