# Pose Progress

**Fitness Pose Progress Tracker.** Fortschrittsfotos ohne Gefummel: Du nimmst ein kurzes Video auf, in dem du deine Posen nacheinander hältst. Die App findet die Posen, wählt pro Pose das schärfste Bild und legt alle Termine einer Pose im gleichen Maßstab nebeneinander.

Alles läuft im Browser, und es gibt keinen eigenen Server. Deine Bilder verlassen dein Gerät nicht. Einzige Verbindung nach außen sind Nutzungsstatistiken der Posenerkennung an Google, siehe [Datenschutz](#datenschutz).

## So benutzt du die App

1. **Aufnehmen.** Tippe auf „Jetzt aufnehmen“ und stelle das Handy fest auf. Die Kamera öffnet sich im Vollbild: oben Schließen (✕, am Rechner auch Esc) und die Meldung zum Ausschnitt bzw. die Aufnahmezeit, in der Mitte das Kamerabild, unten Einstellungen, Auslöser und Kamera wechseln. Unter „Einstellungen“ wählst du Vorlage, Deckkraft, Selbstauslöser (Aus, 5 s, 10 s) und den Ton bei Treffer; die App merkt sich das für das nächste Mal.
   - **Schritt 1: Handy ausrichten.** Zuerst stellst du nur das Handy auf, noch ohne dich davor:
     - **Wasserwaage:** Eine Linie in der Bildmitte zeigt, wie das Handy steht, oben die Anweisung in Grad, z. B. „oben 2,0° von dir weg kippen · oben 1,5° nach links drehen“. „Zu dir“ und „links“ gelten für den, der auf den Bildschirm schaut. Ziel ist die Lage bei deiner letzten Aufnahme in der App, beim ersten Mal senkrecht und gerade. Stimmt es auf 1° genau, werden Linie und Meldung grün und es klingt kurz. Die Lage kommt aus den Lagesensoren; iOS fragt beim ersten Mal nach der Erlaubnis („Bewegung und Ausrichtung“). Ohne Sensoren (z. B. am Rechner) fehlt die Wasserwaage.
     - **Kanten:** Blaue Linien zeigen die Kanten deines letzten Bildes, also Türrahmen, Wandkanten und Möbel. Verschieb das Handy, bis die Kanten des Raums auf den Linien liegen. Dann stimmen Ort, Höhe und Abstand.
     - Dann „Weiter zur Pose“. Mit dem Knopf oben rechts kommst du zurück zu Schritt 1. Unter „Einstellungen“ lässt sich Schritt 1 abschalten („Vorher Handy ausrichten“).
     - Die App speichert die Lage beim Start der Aufnahme mit den Bildern; sie ist das Ziel für das nächste Mal.
   - **Schritt 2: Pose.** Dein letztes Bild liegt halbtransparent als Vorlage über der Kamera. Stell dich so hin, dass du dich damit deckst.
   - Oben prüft die App den Ausschnitt: Sie erkennt in der Vorlage, welche Körperteile zu sehen sind (Kopf, Schultern, Hüfte, Knie, Füße), und verlangt dieselben. Endet die Vorlage an den Knien, müssen also keine Füße ins Bild. Außerdem vergleicht sie, wie groß du im Bild bist, und sagt „etwas näher ran“ oder „etwas weiter weg“, wenn es mehr als 10 % abweicht. Passt beides, steht dort „✓ Ausschnitt wie in der Vorlage“. Ohne Vorlage reicht Kopf bis Hüfte.
   - **Vorlage „automatisch“** (Standard, sobald es gespeicherte Bilder mit erkannter Haltung gibt): Die Vorlage folgt der Pose, die du gerade machst, auch während der Aufnahme. Die App vergleicht dazu gut zweimal pro Sekunde deinen Pose-Fingerabdruck mit den gespeicherten Bildern jeder Pose (wie beim Scan, siehe unten) und legt das letzte Bild der ähnlichsten Pose darüber. Gewechselt wird erst, wenn eine andere Pose zweimal hintereinander besser passt, damit die Vorlage nicht flackert. Unten im Bild steht groß, welche Pose erkannt ist und wie gut sie passt.
   - **Signal bei Treffer:** Triffst du die Pose der Vorlage, wird der Rahmen grün, es klingt zweimal (und das Handy vibriert, wo der Browser das kann). Hältst du sie 3 Sekunden, wird der Rahmen breiter und es klingt dreimal: Dann kannst du zur nächsten Pose. Den Ton schaltest du unter „Einstellungen“ ab („Ton bei Treffer“), der Rahmen bleibt. Du kannst die Vorlage auch von Hand festlegen; dann meldet die App nur Treffer für diese Pose.
   - Mit dem Selbstauslöser (5 oder 10 s) hast du Zeit, dich hinzustellen.
   - Halte jede Pose etwa 3 Sekunden.
   - **Video speichern:** Nach der Aufnahme steht neben dem Aufnahmedatum „Video speichern“. Auf dem Handy öffnet sich das Teilen-Menü (dort „Video sichern“), am Rechner wird die Datei heruntergeladen. Das geht, bis du die Auswahl speicherst.

   Alternativ lädst du über „Progress-Video wählen“ ein Video oder Foto aus der Galerie. Auf Android geht es auch direkt aus der Galerie: Video teilen → Pose Progress (wenn die App installiert ist).

   Der Scan läuft in drei Schritten, die oben in der Statuszeile stehen: „Video öffnen“, „Posen suchen“, „Beste Bilder holen“. Manche Browser auf dem iPhone (Safari, Brave) laden ein Video erst nach einem Tipp. Dann erscheint der Knopf „Video laden“, und nach dem Tipp darauf läuft der Scan von allein weiter.
2. **Prüfen.** Nach dem Scan zeigt die App jede Pose in einer Zeile: links das letzte gespeicherte Bild, daneben Name und Status, darunter die Vorschläge (Zeitpunkt im Video und Übereinstimmung).
   - „✓ sicher“: schon ausgewählt.
   - „Bitte prüfen“ (gelb markiert): Tippe auf das passende Bild.
   - „Nicht gefunden“: eine kurze Zeile ohne Vorschläge.
   - „Im Video suchen“ (bei jeder Pose) öffnet das Video: seitlich über das Video wischen (ganze Breite = 6 s), am Regler ziehen oder mit ±1 Bild bzw. ±1 s.
   - „Nicht speichern“ lässt eine Pose diesmal weg; nochmal tippen nimmt wieder den ersten Vorschlag.

   Posen, die keiner gespeicherten ähneln, erscheinen als „Weitere gehaltene Posen“. Du kannst sie einer Pose zuordnen oder als neue Pose anlegen.
3. **Speichern.** „Auswahl speichern“ legt die Bilder mit dem Aufnahmedatum ab. Danach öffnet sich der Vergleich.
4. **Vergleichen.** Es gibt vier Ansichten: Nebeneinander, Wischen, Überblenden und Verlauf (Daumenkino über alle Termine).
   - **Termine wählen:** Tippe in der Leiste unter dem Bild die Termine an, die du vergleichen willst. Ohne Auswahl sind es der älteste und der neueste. Wechselst du die Pose (Reiter oder im Vollbild), gehen die gewählten Termine mit: Die neue Pose zeigt ihre Bilder von denselben Tagen. Hat sie an keinem davon ein Bild, behält sie ihre eigene Auswahl.
   - **Vollbild:** zeigt alle ausgewählten Termine in einer Zeile über den ganzen Bildschirm. Hältst du das Handy hochkant, dreht die App den Inhalt um 90°, sodass du das Handy nur quer drehen musst, auch wenn die Bildschirmdrehung gesperrt ist. Zoomen funktioniert dort genauso; ✕ oder Esc schließt. Zur nächsten oder vorigen Pose wechselst du durch seitliches Wischen (nicht vergrößert), mit den Pfeilen ‹ › am Rand oder am Rechner mit den Pfeiltasten ← →. Oben links steht, welche Pose du siehst (z. B. „2 / 4“).
   - **Synchroner Zoom:** Doppelt tippen (am Rechner: doppelt klicken) vergrößert eine Stelle, und zwar in allen Terminen gleichzeitig, weil alle Bilder im selben Bezugsrahmen liegen. Vergrößert verschiebt Ziehen den Ausschnitt, zwei Finger (oder das Mausrad) zoomen weiter, bis 6-fach. Nochmal doppelt tippen oder „Ganzes Bild“ zeigt wieder alles. Der PNG-Export übernimmt den Ausschnitt.
   - Die Bilder werden über Punkte auf der Haut aufeinander ausgerichtet, die sich mit Training kaum verschieben:
     - **Von vorne: Brustwarzen und Bauchnabel.** Die App findet sie selbst.
     - **Von hinten: zwei Merkpunkte**, die du einmal auf zwei markante, einzeln stehende Leberflecke setzt (einen oben, einen unten am Rücken). In jedem weiteren Bild schlägt die App die Stelle vor; du tippst den Punkt zum Bestätigen an oder ziehst ihn zurecht.
   - Fehlen diese Punkte (nicht gefunden, verdeckt, Merkpunkte noch nicht gesetzt), richtet die App nach den Schultern aus und sagt es dir. Liegen die erkannten Schulterpunkte enger beieinander als die Hüftpunkte, sind sie mit großer Wahrscheinlichkeit falsch erkannt (etwa beide auf der Wirbelsäule), und die App weist darauf hin. Das hat nichts mit der Figur zu tun: Die Punkte sind Gelenke, nicht die Körperbreite, und die Hüftgelenke sitzen im Becken, bei jeder Figur deutlich enger als die Schultergelenke. Gemeldet wird erst unter dem 0,6-Fachen; in echten Bildern lagen die Schulterpunkte 1,7- bis 2,3-mal so weit auseinander, im einzigen Fehlerfall 0,24-mal.
   - Weitere Punkte wählst du unter „Ausrichtung bearbeiten“ bei „Ausrichten nach“: Hüfte und Halsgrube (die Mulde oben am Brustbein; von hinten: Nacken). Sie zählen nur, wenn sie zu den Ankern passen. Die Auswahl gilt je Pose und bleibt gespeichert, auch in der Sicherung.
   - Unter „Ausrichtung bearbeiten“ siehst du die Punkte und ziehst sie an die richtige Stelle; blasse Punkte zählen gerade nicht. „Punkte zurücksetzen“ erkennt alle Punkte des Bildes neu, wie beim Speichern; selbst gesetzte Punkte und Merkpunkte fallen dabei weg.
   - Die roten Hilfslinien liegen auf Höhe der Punkte, nach denen gerade ausgerichtet wird.
   - Warum diese Punkte: An echten Progress-Bildern (je drei von vorne und hinten, jedes gegen jedes) lagen Leberflecke nach der Ausrichtung über Brustwarzen und Bauchnabel im Mittel 1,9 % der Schulterbreite auseinander (höchstens 2,4 %), über die erkannten Schultern 6–8 % (bis 15 %). Mehr geht kaum: Selbst eine Ausrichtung direkt an den Messpunkten ließ 1,2–1,8 % übrig, den Rest machen Haltung und Kameraperspektive. Von hinten scheiterte jede automatische Variante an mindestens einem Bild; zwei von Hand gesetzte Leberflecke passten dagegen in allen Paaren.
   - Der Bildausschnitt richtet sich nach der Rumpflänge der Referenz. Verschiebst du Punkte, bleibt er, wie er war.
   - Größe, Lage und Drehung kannst du zusätzlich von Hand korrigieren.
   - Stand die Kamera anders (näher, weiter weg, andere Höhe), weist die App darauf hin. Das kann keine Ausrichtung ausgleichen; die Vorlage bei „Jetzt aufnehmen“ hilft, gleich zu bleiben.
   - „Als PNG speichern“ teilt oder lädt das Vergleichsbild herunter.

**Die App lernt mit.** Je mehr Bilder einer Pose gespeichert sind, desto sicherer ordnet sie die Pose im nächsten Video zu. Dafür musst du nichts tun:
- Zu jedem gespeicherten Bild merkt sie sich einen „Fingerabdruck“ der Haltung: die Lage von Nase, Schultern, Ellbogen, Handgelenken, Hüfte und Knien relativ zur Rumpfmitte, gemessen in Rumpflängen, dazu, ob das Gesicht zu sehen ist. Größe im Bild, Abstand zur Kamera, Licht und Kleidung spielen dabei keine Rolle, nur die Haltung.
- Im neuen Video sucht sie gehaltene Abschnitte und vergleicht deren Fingerabdruck mit den letzten 12 gespeicherten Bildern jeder Pose. Die Pose mit dem ähnlichsten Bild gewinnt (nächster Nachbar). Ist der Abstand sehr klein, wählt sie das Bild gleich aus („✓ sicher“), sonst fragt sie nach („Bitte prüfen“).
- Mehr Bilder helfen, weil du eine Pose nie exakt gleich hältst: Mit jedem Termin kennt sie mehr Varianten (Arme etwas höher, Körper etwas gedreht).
- Beim allerersten Video gibt es noch keine Bilder. Dann helfen nur grobe Regeln: schmale Schultern = Seite, von hinten = Rücken, gebeugte oder erhobene Arme = angespannt.

**Tipps für gute Ergebnisse**
- Immer gleicher Ort, gleiches Licht, gleicher Abstand. Die Vorlage hilft dabei.
- Immer derselbe Ausschnitt (z. B. Kopf bis Knie), Handy auf Hüfthöhe und gerade.
- Zwischen zwei Posen kurz bewegen, damit die App die Abschnitte trennen kann.

**Bilder und Termine löschen.** Unter „Posen & Daten → Termine“ stehen alle Aufnahmetermine, neueste zuerst. Tippe einen Termin an, dann siehst du seine Bilder. Jedes Bild hat einen eigenen „Löschen“-Knopf, darunter steht „Ganzen Termin löschen“. Beides fragt einmal nach. Ein einzelnes Bild kannst du auch im Editor löschen.

**Daten sichern.** Die Bilder liegen in der Datenbank des Browsers (IndexedDB). Safari auf iOS kann sie bei Platzmangel oder nach längerer Nichtbenutzung löschen. Speichere deshalb unter „Posen & Daten“ ab und zu eine Sicherung. Sie ist eine ZIP-Datei, in der deine Bilder als normale JPEG-Dateien liegen.

**Als App installieren.** In Chrome, Edge und auf Android erscheint oben „Als App installieren“ (oder im Browser-Menü). Auf dem iPhone: Teilen → „Zum Home-Bildschirm“. Nach dem ersten Start funktioniert die App auch ohne Internet, samt Posenerkennung.

## Browser und Geräte

Die App ist für aktuelle Versionen von Chrome, Edge, Safari und Firefox gedacht, auf dem Handy wie am Rechner. Automatisch getestet wird sie in Chromium, am Desktop und in der Ansicht eines Pixel 7.

- **Aufnahme:** Die App nimmt MP4, wenn der Browser es aufnehmen kann (Safari, neuere Chrome-Versionen), sonst WebM. Sie bittet um ein Schlüsselbild pro Sekunde (`videoKeyFrameIntervalDuration`, Chrome). Ohne das setzt Chrome nur alle paar Sekunden eins (im Test alle 5 s), und jeder Sprung bei „Im Video suchen“ muss bis dahin alle Bilder dekodieren; auf dem Handy kam beim Ziehen dann gar kein Bild mehr. Außerdem läuft beim Spulen immer nur ein Sprung, danach geht es direkt zur zuletzt gewählten Stelle.
- **PNG speichern:** Auf Touch-Geräten öffnet sich das Teilen-Menü, sonst wird die Datei heruntergeladen.
- **Posenerkennung:** MediaPipe 1.4 braucht WebAssembly mit SIMD, also mindestens Safari 16.4 (iOS 16.4), Chrome 91 oder Firefox 89. Auf älteren Geräten startet die App ohne Erkennung, und die Bilder lassen sich über „Im Video suchen“ von Hand übernehmen.
- **Teilen an die App:** nur auf Android mit installierter App (Web Share Target). iOS bietet das für Web-Apps nicht an.
- **Scan:** Die App spielt das Video stumm im Schnelldurchlauf ab und wertet dabei Bilder aus (`requestVideoFrameCallback`). Ältere Browser ohne diese Funktion springen Bild für Bild durchs Video. Das geht auch, ist aber vor allem auf iOS langsamer.

Die Kamera braucht einen sicheren Kontext, also HTTPS oder `localhost`.

## Lokal starten

Die Seite muss über einen Webserver laufen. Per `file://` funktionieren ES-Module und das Modell nicht.

    npm start                                  # im Repo-Wurzelordner
    python3 -m http.server 8000 --directory app  # gleichwertig

Dann http://localhost:8000 öffnen. Es gibt keinen Build-Schritt: Die Dateien in `app/` werden so ausgeliefert, wie sie sind.

## Aufbau

    index.html            nur Markup, drei Ansichten: Hinzufügen, Vergleichen, Posen & Daten
    css/                  base.css (Grundlagen, Navigation, Handy-Anpassungen), add.css, compare.css, data.css
    js/                   ES-Module, Einstieg main.js
    sw.js                 Service Worker: Offline-Start, Annehmen geteilter Videos
    manifest.webmanifest  App-Name, Icons, Teilen-Ziel
    icons/                App-Icons
    mp/                   MediaPipe Tasks Vision 1.4.0 und das Modell „Pose Landmarker (Full)“, siehe mp/README.md
    fonts/                Inter und Inter Tight (variabel, nur lateinische Zeichen, SIL OFL)

Eine Content-Security-Policy in `index.html` erlaubt nur eigene Dateien und Verbindungen zum eigenen Server, dazu als einzige Ausnahme `https://odml.pa.googleapis.com` für die Nutzungsstatistik von MediaPipe. Jede andere Verbindung nach außen blockiert der Browser.

### Module

| Modul | Aufgabe |
| --- | --- |
| `main.js` | startet alles: Datenbank öffnen, Module initialisieren, Modell laden; Service Worker, Installieren, geteilte Dateien |
| `util.js` | DOM-Kurzformen, Formatierung, Canvas- und Blob-Helfer, Teilen/Herunterladen |
| `events.js` | kleiner Event-Bus (`on`/`emit`), damit sich die Module nicht gegenseitig importieren |
| `views.js` | Umschalten der drei Ansichten, `whenShown` für Arbeit erst beim Anzeigen |
| `store.js` | IndexedDB, Posenliste, Bild- und Vorschaubild-Cache, Sicherung und Wiederherstellung |
| `zip.js` | ZIP schreiben (ohne Kompression) und lesen (auch mit Deflate) für die Sicherung |
| `detect.js` | MediaPipe-Anbindung (Grafikkarte oder CPU), Pose-Fingerabdruck, Abstände, Regeln, Schärfe, Punkte-Ausrichtung |
| `skin.js` | Brustwarzen und Bauchnabel im Bild finden, Merkpunkte auf Leberflecke einrasten |
| `video.js` | Video öffnen (inkl. iOS-/WebM-Sonderfälle), Abtasten beim Abspielen, Springen, Bildrate, Metadaten |
| `frames.js` | Einzelbild aus dem Video holen, schärfstes Nachbarbild suchen |
| `scan.js` | Video abtasten → gehaltene Abschnitte → Vorschläge pro Pose; Fotos |
| `session.js` | Zustand des aktuellen Videos: Quelle, Auswahl, weitere Posen |
| `review.js` | Vorschläge anzeigen, Feinauswahl im Video, Speichern |
| `camera.js` | Aufnahme in zwei Schritten (Handy ausrichten, dann Pose), Vorlage, Live-Prüfung (Ausschnitt, Pose-Zuordnung, Treffer-Signal), Selbstauslöser, MediaRecorder |
| `level.js` | Wasserwaage aus den Lagesensoren: Neigung und Drehung des Handys, Vergleich mit der letzten Aufnahme |
| `align.js` | Ähnlichkeitstransformation über die Körperpunkte, Zeichnen der Vergleichsbilder |
| `compare.js` | Vergleichsansicht: Termine, Modi, Regler, Warnungen, PNG-Export |
| `zoom.js` | Synchroner Zoom im Vergleichsbild: Doppeltippen, Ziehen, zwei Finger, Mausrad |
| `stats.js` | Messwerte für die technischen Details (nur im Arbeitsspeicher) |
| `nerd.js` | „Technische Details“ unter „Posen & Daten“ |
| `editor.js` | Punkte verschieben, Merkpunkte setzen und vorschlagen, Feinkorrektur mit Vorschau |
| `upgrade.js` | Ergänzt bei älteren gespeicherten Bildern einmalig neue Ausrichtungspunkte |
| `data.js` | Posen umbenennen, löschen, anlegen; Termine mit Bildern ansehen und löschen; Sicherung |

Module, die auf Änderungen anderer reagieren, hören auf Events, statt einander direkt aufzurufen. Die Events heißen `data-changed`, `compare:redraw`, `compare:drawn`, `compare:focus`, `editor:open`, `pose:renamed` und `pose:deleted`.

## Wie die Erkennung funktioniert

1. **Abtasten.** Das Video läuft stumm im Schnelldurchlauf (bis 4-fach), und 2,5 bis 4 Bilder pro Sekunde Video werden in 480 px Breite ausgewertet. Die Geschwindigkeit passt sich an, damit die Erkennung mitkommt. MediaPipe (PoseLandmarker) liefert pro Bild 33 Körperpunkte. Beim Start misst die App, ob die Grafikkarte oder die CPU schneller ist, und nimmt die schnellere. Was sie gewählt und gemessen hat, steht unter „Posen & Daten“ → „Technische Details“, zusammen mit Daten zum letzten Scan (Auflösung, Bildrate und woher sie stammt, Zahl der abgetasteten Bilder, Dauer) und zum Speicher.
2. **Fingerabdruck.** Aus 11 Punkten (Nase, Schultern, Ellbogen, Handgelenke, Hüften, Knie) wird ein Vektor relativ zur Rumpfmitte gebildet, gemessen in Rumpflängen und gewichtet mit der Sichtbarkeit der Punkte, dazu ein Wert für „Gesicht sichtbar“. Damit spielen Abstand zur Kamera und Position im Bild keine Rolle.
3. **Gehaltene Abschnitte.** Ändert sich der Fingerabdruck von Bild zu Bild um weniger als `STILL = 0.08`, und das für mindestens 4 Bilder (etwa 1 s), gilt die Pose als gehalten. Ähnliche Abschnitte, die nah beieinander liegen, werden zusammengelegt.
4. **Zuordnung.** Der mittlere Fingerabdruck jedes Abschnitts wird mit den letzten 12 gespeicherten Bildern jeder Pose verglichen. Fehlen passende Abschnitte, kommen einzelne ruhige Bilder dazu (mit geglättetem Fingerabdruck). Weil die Erkennung von Bild zu Bild leicht schwankt, gelten Abstände, die sich um weniger als 0.03 unterscheiden, als gleich. Dann gewinnt der längere, danach der frühere Abschnitt. So liefert dasselbe Video bei jedem Scan dieselben Vorschläge.
   - Abstand unter 0.4: „sicher“
   - unter 0.6: „Bitte prüfen“
   - sonst „weitere Pose“

   Ohne gespeicherte Bilder greifen Regeln, und die Vorschläge sind immer „Bitte prüfen“.
5. **Bestes Bild.** Um den gewählten Zeitpunkt werden ±2 Videobilder in voller Auflösung gelesen, mit der echten Bildrate des Videos (aus der MP4-Datei oder beim Abspielen gemessen). Das schärfste (Laplace-Varianz) wird als JPEG mit 1440 px Breite gespeichert, dazu ein Vorschaubild mit 240 px.
6. **Ausrichtung.** Jedes Bild wird nach der Methode der kleinsten Quadrate auf die Referenz abgebildet (Skalierung, Verschiebung, optional Drehung), dazu kommt die Feinkorrektur. Der Körper wird dabei nicht verzerrt.
   - Anker: von vorne Brustwarzen und Bauchnabel, von hinten die Merkpunkte, sofern beide Bilder sie haben (gefunden oder selbst gesetzt, mindestens zwei Punkte). Sonst die Schultern.
   - Seiten: In jedem Paar (Schultern, Hüfte, Brustwarzen) zählt der Punkt weiter links im Bild als erster. MediaPipe vertauscht von hinten manchmal links und rechts; sonst käme ein gespiegeltes oder auf dem Kopf stehendes Bild heraus.
   - Weitere gewählte Punkte prüft die App gegen die Anker: Erlaubt sind 12 % ihres Abstands zur Mitte der Anker, mindestens 0,18 Schulterbreiten; selbst gesetzte Punkte bekommen doppelt so viel. Weiter weg oder bei einer Sichtbarkeit unter 0,5 bleibt der Punkt weg. Die Grenze stammt aus echten Vergleichen: Hüfte auf den Fäusten 0,27, Hüfte von hinten 0,21, brauchbare Hüfte 0,12 Schulterbreiten.
   - Brustwarzen (`skin.js`): Rumpfausschnitt so verkleinert, dass die Schultern 200 px breit sind, in Lab umgerechnet; gesucht werden rötlich-dunkle Flecken (a* − 0,89·L) mit einer Differenz zweier Weichzeichnungen (σ = 0,028 und 0,084 Schulterbreiten), je eine links und rechts der Mitte, 0,12–0,6 Schulterbreiten unter der Schulterlinie. Sie zählen, wenn beide kräftig genug sind (Kontrast ab 12; gemessen: Brustwarzen 13–15, bestes Fehlsignal auf einem Rücken 10), 0,45–0,9 Schulterbreiten auseinanderliegen und etwa auf einer Höhe sind. Bauchnabel: dunkelster kleiner Fleck auf der Mittellinie, 0,9–1,6 Brustwarzenabstände tiefer. Dauer etwa 0,1 s pro Bild.
   - Merkpunkte: Der Vorschlag kommt aus einem Bild derselben Pose, in dem du sie schon gesetzt hast, umgerechnet über die aktuelle Ausrichtung, und rastet auf den dunkelsten kleinen Fleck im Umkreis von 0,05 Schulterbreiten ein. Liegen zwei Leberflecke dicht beieinander, kann er den falschen nehmen; deshalb zählt er erst nach deiner Bestätigung.
   - Ansicht: von vorne nur, wenn MediaPipe das Gesicht sieht und die linke Schulter rechts im Bild liegt; sonst von hinten. „Rücken“ oder „hinten“ im Posennamen gilt immer als Rückenansicht. Der rote Punkt sitzt dann am Nacken, zwischen Schulter- und Ohrenmitte, sonst an der Halsgrube.
   - Ältere Bilder bekommen neue Punkte beim nächsten Start einmalig aus dem gespeicherten Bild, lokal auf dem Gerät. Schultern, Hüfte und selbst gesetzte Punkte bleiben unverändert.
   - Hinweise: Person über 12 % größer oder kleiner im Bild (Kamera näher oder weiter weg), mittlere Restabweichung über 8 % der Schulterbreite.

Die Schwellen stehen kommentiert oben in `js/scan.js`.

## Datenmodell

IndexedDB-Datenbank `koerper-verlauf` (Name aus der Zeit, als die App „Körper-Verlauf“ hieß; bleibt, damit gespeicherte Bilder erhalten bleiben), Version 1:

- `meta` / `poses`: Liste der Posennamen in Anzeigereihenfolge.
- `meta` / `pointChoices`: Auswahl „Ausrichten nach“ je Pose, z. B. `{"Vorne locker": {"nl": true, "navel": false, "nose": true}}`. Fehlende Gruppen bekommen den Standard (Brustwarzen, Bauchnabel, Merkpunkte, Schultern an; Hüfte, Halsgrube aus).
- `entries`: ein Eintrag pro gespeichertem Bild.

```js
{
  id, pose, date,        // Datum als 'YYYY-MM-DD'
  created,               // Zeitstempel in ms
  img:   { buf, type },  // JPEG, 1440 px breit
  thumb: { buf, type },  // JPEG, 240 px breit (fehlt bei alten Einträgen und wird nachträglich erzeugt)
  W, H,                  // Bildgröße
  pts,                   // Ausrichtungspunkte in Pixeln: ls, rs, lh, rh, nose (Halsgrube bzw. Nacken), navel,
                         // nl, nr (Brustwarzen), m1, m2 (Merkpunkte am Rücken) → [x, y]; kn (Kniemitte) aus Stand 2 wird nicht mehr benutzt
  ptsV,                  // Stand der Punkte (3 = mit Brustwarzen und gefundenem Bauchnabel); ältere werden beim Start ergänzt
  pv,                    // Sichtbarkeit bzw. Fundsicherheit dieser Punkte, 0–1 (fehlt bei alten Einträgen)
  moved,                 // im Editor selbst gesetzte Punkte, z. B. { lh: true }
  frameT,                // Rumpflänge vor dem ersten Verschieben; hält den Bildausschnitt fest
  view,                  // 'front' oder 'back' (fehlt bei alten Einträgen)
  desc,                  // Pose-Fingerabdruck (23 Zahlen), fehlt ohne erkannte Person
  src, t,                // Quelldatei und Zeitpunkt im Video
  lens,                  // Kamera-Infos aus den Video-Metadaten, falls vorhanden
  adj: { s, dx, dy, r }  // Feinkorrektur: Größe, Verschiebung, Drehung
  cam: { pitch, roll }   // Lage des Handys bei einer Aufnahme in der App, in Grad (fehlt sonst)
}
```

Die Sicherung ist eine ZIP-Datei:

    sicherung.json        {app: 'pose-progress', version: 2, poses, entries}; bei img steht der Pfad zum Bild
    bilder/<id>.jpg       die Bilder in voller Größe

Die Vorschaubilder sind nicht enthalten und werden nach dem Laden neu erzeugt. Ältere Sicherungen (mit `app: 'koerper-verlauf'`, auch die JSON-Datei von Version 1 mit Bildern als Data-URL) lassen sich weiterhin laden.

Der Service Worker legt drei Zwischenspeicher an:
- `kv-app`: App-Dateien, zuerst aus dem Netz
- `kv-assets-v2`: MediaPipe und Schriften, zuerst aus dem Speicher
- `kv-geteilt`: kurz die zuletzt geteilte Datei

## Datenschutz

Videos, Fotos, Körperpunkte, Posennamen und Sicherungen werden nur auf dem Gerät verarbeitet und gespeichert.

**Ausnahme: Nutzungsstatistiken von MediaPipe an Google.** Die Posenerkennung ist `@mediapipe/tasks-vision` 1.4.0 von Google. Seit Version 1.0 sendet die Bibliothek Nutzungsstatistiken. Die App weist oben auf jeder Seite darauf hin und erklärt es unter „Posen & Daten → Datenschutz“.

| | |
| --- | --- |
| Empfänger | Google, `POST https://odml.pa.googleapis.com/v1/log` |
| Zeitpunkt | beim Laden bzw. Schließen der Erkennung und danach etwa einmal pro Minute, solange die App offen ist |
| Inhalt | Version der Bibliothek, Art der Aufgabe, Plattform (Web), Ladezeit, Anzahl und Dauer der Auswertungen, Fehlerzähler (Protobuf, im Test 38 bis 141 Byte) |
| Nicht enthalten | Bilder, Videos, Körperpunkte, Posennamen, Nutzer- oder Gerätekennung |
| Nebenbei sichtbar | wie bei jeder Verbindung IP-Adresse, User-Agent und Herkunft (Adresse der App) |

Laut Google dienen die Daten dazu, MediaPipe zu messen, zu warten und zu verbessern ([Hinweis von Google](https://goo.gle/mediapipe-privacy)). Google schreibt im README der Bibliothek außerdem: „You are responsible for obtaining informed consent from your app users about Google's processing of MediaPipe metrics data as required by applicable law.“ Ob dafür ein Hinweis reicht oder eine Einwilligung nötig ist, hängt vom Einsatz ab (in der EU z. B. DSGVO und TDDDG).

Die Tests fangen diese Meldungen ab, statt sie zu senden, und prüfen, dass sie klein sind und keine Bilddaten enthalten.

## Lizenzen

- MediaPipe Tasks Vision 1.4.0 und das Pose-Landmarker-Modell: Apache 2.0 (Google), siehe `mp/tasks-vision-1.4.0/LICENSE`
- Inter und Inter Tight: SIL Open Font License 1.1, siehe `fonts/OFL-*.txt`
