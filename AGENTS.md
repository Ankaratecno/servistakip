<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `get_connector_setup_url` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules

- Use stable bypass ids: stop skips must survive renumbering.

- The cockpit image is a real file in the repo (`src/assets/cockpit.webp`, bundled import in MapView), never a CDN `.asset.json` pointer; gauge/wheel CSS uses its 1008×1681 pixel coordinates. Why: the user moves the project by ZIP and CDN pointers break in other projects.

- `pages/` and `vite.pages.config.ts` are the static GitHub Pages SPA build (`bun run build:pages`), not app routes; app pages stay in `src/routes/`. Why: the repo also deploys to GitHub Pages via `.github/workflows/ci.yml`.
- Keep the template's strict tsconfig flags; imported code is fixed to satisfy them rather than relaxing the config. Why: the platform typecheck uses them.
- The map (`src/components/MapView.tsx`) is MapLibre GL on an OpenFreeMap vector style, not Leaflet; it sets the worker with `setWorkerUrl` from `maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url`. Why: tilt, rotation and 3D buildings need WebGL, and Vite cannot find the worker on its own.
- The MapLibre container gets its size from a wrapper element, never from `absolute`/`inset` classes on itself. Why: maplibre-gl.css forces `position: relative` on the container and it collapses to zero height.
- The map style is edited in one pass before first render by `buildMapStyle` (`src/lib/map-style.ts`) through the `transformStyle` map option; no `setPaintProperty` or `addLayer` after load, except the one building-height swap when the cockpit toggles. Why: restyling after load made the map open late and stutter on phones.
- The map vehicle is DOM slices stacked with `translateZ` inside a map-aligned marker (`busElement` in `MapView.tsx`, `.map-van-*` in `src/styles.css`); no `filter`, `opacity` or `overflow` on `.map-bus-root`/`.map-bus-badge`/`.map-van`. Why: those properties flatten `preserve-3d` and the van collapses to a flat sticker.
- Waypoints that serve a stop carry `linkedTo` stop ids in `src/lib/stops.ts`; `resolveRoute` drops them when all linked stops are skipped. Why: skipping a stop must also drop its detour so ETA stays right.
- Cockpit asphalt and normal yellow navigation use the same `service-route` GeoJSON with a `cockpit` property and prebuilt layer filters; never generate a separate cockpit path. Why: start changes, stop skips and progress trimming must affect both identically.
- Clear obsolete route geometry on stop-list changes and ignore superseded route responses on driver and passenger screens. Why: an older request must not restore a skipped detour.
- Telsiz cues and microphone filtering live in `src/lib/telsiz.ts`; abort microphone requests on release, including pending permissions. Why: a late permission grant must not leave the microphone live.
- Passenger telsiz uses a separate PeerJS media call marked `metadata.type = "telsiz"`, accepted only from an open passenger connection; the driver mixes it into the broadcast so the whole service hears it, unless the driver has that passenger selected as the private channel (`riderSpeechIsPublic` in `src/lib/telsiz-channel.ts`). The speaking passenger's own radio is muted while the key is down. Why: the user wants passenger speech heard by everyone without echo.
- Station jingle scheduling lives in `src/lib/station-jingle.ts`; MP3 URLs use the Vite base via `voice-assets.ts`, and Enteresan's MP3 is bundled in `public/audio`. Why: GitHub Pages subfolder hosting and ZIP transfers must not depend on Lovable-only asset paths.
- Web Push uses the user-managed Supabase deployment in `deployment/servistakip-push`; browser code calls its HTTPS endpoint so both static sites work without Lovable Cloud. Why: static hosts cannot run a notification sender.
- Push subscription mutations require an owner capability; direct table access is denied, and driver sends require a verified Supabase JWT and protected notification role. Why: public browser keys and the existing UI password cannot authorize broadcasts.
- Keep VAPID private keys and cron credentials only in external Supabase secrets; shared scheduling/ETA rules live beside the external sender and have unit tests. Why: source ZIPs and GitHub repositories are public artifacts.

- Departure push keying and weekday rule: see `deployment/servistakip-push/AGENTS.md`.
- Driver screen sign-in is the external Supabase email/password account checked by the push function's `authorize` action (`src/lib/driver-auth.ts`), with the session kept in localStorage and refreshed; no password in source. Why: the repo is public and the driver should not log in every day.
- The passenger map tab shows one floating bottom card (`src/components/PassengerSheet.tsx`); it reports its closed height and the map wrapper passes it down as the `--map-bottom-inset` CSS variable that MapView's bottom buttons and MapLibre's bottom controls read. Why: the map is full height, so anything pinned to its bottom edge would hide behind the card.
- Push enrolment and attendance state comes from one `usePassengerPush` call in the passenger page and is shown only in the bottom card; the enrolled stop id is remembered in localStorage and re-registered when the stop changes. Why: duplicate panels showed different answers, and there is no separate "renew" button.
- In-app approach feedback is decided by `approachCue` in `src/lib/approach-alert.ts` (tested): nothing at the near stage, one soft chime plus short vibration and a card pulse at arriving; no local `Notification` from the page. Why: Web Push already notifies, and the loud in-app alarm annoyed passengers.
- Passenger radio/telsiz (`PassengerRadio.tsx`, `PassengerTelsiz.tsx`) and info (`PassengerInfo.tsx`) tabs are single full-height screens without page scroll, titles or stacked `.panel` cards; controls inside them stop touch propagation so tab swipes don't fire. Why: the user wants one glanceable screen per tab.

- Mobile panes share `mobile-app-shell` and in-flow navigation; no map height floor. Why: short phones must not scroll the page.
- `PassengerRadio` shares role visuals; driver lists open inside the pane. Why: no stacked panels.
- `telsiz-hardware.ts` binds only running trips; `hangup`, `togglemicrophone`, `stop`, `seekto` and `seekbackward` only close the key (the last three are ignored right after a toggle), and duplicate signals are debounced. Why: some stereos send rewind or stop instead of previous-track; privacy first.
- `bindTelsizHardware` binds whenever the trip is running (`active`), with no manual enable button; `previoustrack`/`MediaTrackPrevious` and play/pause toggle the telsiz key, `nexttrack` steps the telsiz channel and never skips music during a trip, and `holdPositionAtStart` pins the Media Session position at 0 while bound. Why: the car stereo keeps the hook and mute keys for itself, and a stereo rewinds instead of sending previous-track once a song passes 3 seconds.
- Driver key auto-closes on silence after speech (`ingestMicLevel`, tested). Why: drivers forget it.
- Stereo text while the key is held: `telsizScreen` via `setTelsizDisplay`; song title returns after the closing cue.
- Learned stop-pair times (`travel-learning.ts`, `travel-stats.ts`, `deployment/durak-ogrenme.sql`) replace OSRM time plus dwell in passenger ETA. Why: a learned passage already includes dwell.
- The closed passenger card is one two-column `flex` row (info left, attendance buttons and bell right) and never stacks extra rows; status notices replace the small label line. Why: on 360x640 phones with the browser toolbar visible a taller card hides the map.
- The driver announces the current telsiz speaker to every passenger with a `telsiz-speaker` packet (`TelsizSpeakerPayload` in `src/lib/telsiz.ts`); `DriverInfoBadge` swaps the plate for the speaker's name and stop while it lasts, worded by the tested `speakerBadge`. Why: passengers must see who is on the line without opening the radio tab.
- On a `talkOnly` station `PassengerRadio` hides song request, play/pause, volume and track buttons and shows the channel line plus `talkControls`; the driver's station chips live there so the driver can always leave the telsiz station. Why: live speech has nothing to play, skip or request.
- The passenger screen has no cockpit ("Sürücü gözü") button and does not follow the driver's cockpit state (`cockpitButton={false}` on MapView). Why: the user removed it from the passenger side for now.
- Passenger audio turns on at the first touch anywhere on the page unless the passenger switched it off themselves. Why: browsers block sound without a gesture and the user does not want a separate "listen" tap.
- Driver telsiz channels come from `src/lib/telsiz-channel.ts` (tested): 0600 is the general channel, 0601 is reserved as the riders' private line to the driver (a `telsiz` call with `metadata.private`, never mixed into the broadcast), connected riders follow from 0602 by code. A private channel sends the driver's microphone in its own call marked `metadata.type = "telsiz-private"`, never into the broadcast. Why: the driver assigns and picks codes, passengers never type one.
- Radio bars are `LiveBars`, drawn from an `AnalyserNode` on the real stream (driver: the broadcast destination; passenger: the received call) and never connected to the speakers; without an analyser the CSS animation plays. Why: the user wants the bars to follow the actual voice.
- The static build is installable from both `https://ankaratecno.github.io/servistakip/` and `https://tanerbaysal.liveblog365.com/`: manifest paths stay relative, `pages/index.html` uses `%BASE_URL%`, and both hosts must be listed in `src/lib/web-push.ts` and `deployment/servistakip-push/index.ts`. Why: one ZIP serves a subfolder site and a root site.
- `.github/workflows/hosting.yml` builds for the domain root, adds the Apache `.htaccess`, uploads the `servistakip-hosting` artifact and deploys over FTP only when the `FTP_*` secrets exist; `ci.yml` stays the user's own lint-free file. Why: the user cannot download the Pages artifact and hosts a second copy on ProFreeHost.
