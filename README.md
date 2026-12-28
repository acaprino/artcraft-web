# artcraft-web

**artcraft-web è la parte web di ArtCraft.** I pacchetti WebAssembly permettono di incorporare anteprime di documenti in siti e applicazioni web. Il browser legge il file in locale, senza modificarlo.

| Motore originale | Formati | Pacchetto web |
| --- | --- | --- |
| [PdfCraft](https://github.com/storytold/pdfcraft) | PDF | `@artcraft-web/pdfcraft` |
| [WordCraft](https://github.com/storytold/wordcraft) | DOCX | `@artcraft-web/wordcraft` |
| [GridCraft](https://github.com/storytold/gridcraft) | XLSX, XLSM | `@artcraft-web/gridcraft` |
| [DeckCraft](https://github.com/storytold/deckcraft) | PPTX, PPTM | `@artcraft-web/deckcraft` |

Scarica il pacchetto dalla [pagina delle release](https://github.com/acaprino/artcraft-web/releases/latest). La [demo](demo/) mostra come usare un Web Worker per documento e ottenere il PNG e il testo selezionabile di ogni pagina.

I font disponibili e i contenuti supportati possono influire sull’anteprima. Dopo il rendering, consulta `JSON.parse(doc.metadata()).warnings` per gli avvisi del motore.

## Licenza

Come i motori originali, il codice è disponibile a scelta sotto [MIT](LICENSE-MIT) o [Apache 2.0](LICENSE-APACHE). I font e gli altri componenti di terze parti mantengono le proprie licenze, incluse nei pacchetti.
