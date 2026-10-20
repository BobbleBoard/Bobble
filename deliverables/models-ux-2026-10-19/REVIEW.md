# Models page and Storage: review and work order (2026-10-19)

The user's request (2026-10-19): "model manager needs to be actually usable and storage management UI needs to be much more in line with the rest of the app and can't have things like, needs to be more user friendly unless they want it to be technical."

Four problems added the same day, each treated as a must-fix:

1. Awkward snaps: some clicks make the layout jump.
2. A running download loses its bar when you leave the page and come back, and pressing Quick Download then says "download already in progress".
3. Search seems broken, especially on Recommended.
4. Hover effects are poor, especially on Quick Download. It must be its own button: one click starts the download and does not open the model card.

Method: I used the real app headlessly (`tests/e2e/models-ux-look.mjs`), with every channel stubbed in main (`tests/e2e/_models-fixture.mjs`). No network, no download, no file touched. I ran it in user and power mode, light and dark. The "before" images are in `before/`, named `<mode>-<theme>-NN-<screen>.png`, with the measurements in `before/<mode>-<theme>-results.json`.

---

## The ideal, before looking

What this surface is for: a person arrives with one of six jobs, and each should take seconds.

- **Find a model for a purpose.** "I want to make pictures." Type the purpose or the name, or pick the kind ("Images"), and get a short list. One obvious pick sits at the top, already chosen for this Mac.
- **Understand whether it fits.** One plain sentence beside the button, such as "6 GB · fits this Mac". It should never be a coloured dot you have to hover to read. When something won't fit, say so in words and offer the size that will.
- **Download it and see progress.** One click and done. The button turns into a bar in place. The bar is still there when you come back an hour later, on every surface that shows that model, and in the tray.
- **See what is on the Mac.** Every model, whatever it makes, grouped by what it makes. Each shows its size on disk, which one is in use, and a "Use" button.
- **Switch between installed models.** "Use" is the primary action on each installed chat model. The model in use says "In use". A model that makes pictures, video, sound or 3D opens the studio that runs it.
- **Free disk space safely.** Start with a picture of the disk: how full it is and what takes the room, like macOS Storage. Then suggest what is safe to remove: unfinished downloads, leftovers, models not used in a while. Removing goes to the Trash, so it can be undone, and the confirmation says in plain words what you lose ("You can download it again from Discover"). Nothing that is serving right now can be removed.

What the best version makes effortless that most make fiddly:

- Choosing a file. A newcomer never sees "UD-Q4_K_XL". They see "Balanced · 6 GB · fits this Mac". The expert in power mode, or behind "Show details", sees the exact quant names, file sizes, engine, repo and path.
- Coming back. The page rebuilds every in-flight download, every "In use" mark and every on-disk state on each mount, from the stores and from main. Nothing lives only in component state.
- Calm motion. Things that open grow into place. Tabs never move the content under them. A selection never rearranges the page.

States nobody designs:

- **Empty:** "No models on this Mac yet", with the one recommended pick for this Mac as a button.
- **One item:** no grouping chrome around a single model.
- **Hundreds:** search across names, families, what a model makes and its size, with a plain "Nothing matches" line that offers to search all of Hugging Face.
- **Failing:** words with the fix, never raw red text.
- **Half-done:** an interrupted download is named as such, with "Remove" or "Resume".
- **Offline:** Recommended and On this Mac still work. Only All needs the network, and it says so.

Day 200 against day 1: power mode adds raw identifiers (quant ladder, repo, path, engine, the folder tree, engines and tools, Change location), but the page keeps the same layout. Power mode adds detail; it does not swap in a control panel.

What would make someone screenshot it: the Storage summary bar, which shows the disk in one glance in the app's own hues, and a download bar that is still there when you come back.

---

## The references

**LM Studio (Discover/model search and "My Models").**
- Good: a list on the left and a detail pane on the right that never rearranges. The quant list is labelled with "Full GPU offload possible" or "Partial", in words. In My Models, every row has an Eject or Load action.
- Bad: raw GGUF names everywhere by default. A newcomer can't tell Q4_K_M from Q5_K_S. My Models is a dense table that reads like a file manager.
- Take: the stable list plus pinned detail; fit stated in words beside each choice; load as the primary action on installed rows.

**Ollama (app and library).**
- Good: radical restraint. A model is a name, a size and one button. Library rows read "8b · 4.9GB".
- Bad: almost no fit guidance. It cannot show what is using the disk.
- Take: the size-and-name row with one action, and nothing else on the face.

**Unsloth Studio hub (open source, `studio/frontend`).**
- Good: the quant list's order is the recommendation (download status, then fit class, then size). Fit copy is in words ("Full GPU offload", "Might fit", "Won't fit").
- Bad: five fit estimators that disagree. Badges were removed from rows because they wrapped. GB is shown base-1000 while budgets use 1024³.
- Take: sort-is-the-recommendation (already ported), and fit words instead of a coloured dot.

**macOS System Settings › General › Storage.**
- Good: one stacked bar, colour-coded by category with a legend, then "Recommendations": a row per suggestion, a sentence on what it does and why, and one button. Then categories as a list, each with its size and an info button.
- Bad: the category list hides the actual items behind a second sheet.
- Take: the summary bar plus legend, the recommendations block with plain sentences, and categories as grouped lists of real items.

---

## The work order

Ordered by impact. Ids are referenced in the commit and in "after" captions.

### A. Broken (must-fix, the user's four, plus what the probe found)

- **A1. Search does nothing on Recommended.** `before/user-dark-03-search-recommended.png`: typing "kokoro" still shows all 27 families (`results.json → search: 27 → 27 → 27 → 27`). `recommendedFamilies(filters.outputs)` never reads `filters.query`.
  - Fix: filter families by name, org, family id, what it makes, each version's label, note and jobs, and a size ("9b", "8 GB").
  - Top Recommended hides while a search is active, so the page doesn't argue with itself.
  - No match: "Nothing in Recommended matches "zzzz"." plus a button to "Search all of Hugging Face".
- **A2. A running download loses its bar on remount.** `before/user-dark-06-downloading.png` shows the bar. After Connectors → Models it is gone (`07-return.png`, `barAfterReturn: false`). Pressing Quick Download again shows "A download is already running." (`07b-second-click.png`).
  - Cause: the GGUF download's owner is `busyId`, which is component state.
  - Fix: derive the repo in flight from `useLlmStore.download.modelId` → catalog `hfRepo` on every render. Show the bar on the family header, the version row, the Top Recommended card, the detail pane and On this Mac. The tray reads the same store.
  - A second Download while one runs says, in words, which model is downloading, and queues nothing.
- **A3. Quick Download opens the model card.** `quickDownload: paneBefore "Gemma 4 E4B" → paneAfter "Qwen3.5 9B"`. `downloadVariant()` calls `setSelected()`, and so does Top Recommended's `onDownload`.
  - Fix: download only. The card or row body opens details; the button only downloads.
- **A4. Quick Download's hover is invisible.** Rest `rgb(0,166,166)`, hover `rgb(0,166,166)`, only `opacity: .9` (`results.json → quickHover`). There is no pressed state.
  - Fix: one shared action button for the page (`.pd-model-btn`). Hover mixes the accent 14% toward the text colour (lighter on dark, darker on light) and adds a 3px accent halo. Pressed scales to 0.97 on the accent's active shade. Reduced motion drops the scale.
  - Every Download, Quick Download and Use on the page uses it, at two heights (28 in rows, 32 on cards and the pane).
- **A5. Snaps.**
  - On this Mac and All: clicking a row turns the table into a card list (`deviceRowClick.maxJump 40`, `09-device-detail.png`). The layout changes under the pointer. Fix: one list-plus-pinned-pane layout that never changes on selection.
  - Tabs: Storage drops the search and filter rows, so its content starts 98 px higher than Discover's (`storageTop 244` against the filter row on Discover). Fix: one toolbar row of fixed height on every tab.
  - Storage folders open instantly, pushing rows down in one frame. Fix: grid-rows reveal at `--pd-duration-slow`, with no motion under reduced motion.
  - The detail pane swaps content in one frame. Fix: a 160 ms fade on the new model.
  - A notice banner appears above the list and pushes everything down. Fix: notices live inside the fixed toolbar area and reveal in place.
  - Family cards open over 200 ms ease-out with a 36 px first-frame jump. Fix: 260 ms on the standard curve, with no animation under reduced motion.
- **A6. On this Mac lies.**
  - It lists only the two chat models. The three generation models on disk (Mage-Flow, Kokoro, TRELLIS) are missing (`08-device.png`).
  - The size column shows the largest quant the catalog knows (7.6 GB) rather than what is on disk (5.9 GB).
  - Fix: list everything on disk from the catalog and the store index, with the real `downloadedBytes`/`bytes`.
- **A7. You cannot switch models from On this Mac.**
  - Every row's action is a disabled grey "On disk" button. Nothing marks the model in use.
  - Fix: "Use" (chat: `activateLocalModel`, others: open their studio), and an "In use" pill on the serving model.
- **A8. A stale error follows you across tabs.** "A download is already running." shows on On this Mac and on Storage (`08-device.png`, `10-storage.png`). `downloadError` in the store never expires.
  - Fix: clear it on tab change and on the next download, and show it in words.

### B. Information architecture and copy (user mode must be plain)

- **B1. Detail pane: two Download buttons.** A headline "Download" pill sits above a quant row that also says "Download" (`05-detail.png`). One action only: the headline button, labelled with what it fetches ("Download · 6 GB").
- **B2. Fit is a coloured dot with a tooltip.** Fix: a sentence under the name, "6 GB download · fits this Mac" (or "Tight on this Mac: expect slowdowns" or "Too big for this Mac"). The same words appear on version rows and Top Recommended.
- **B3. Raw quant names in user mode.**
  - Where: "Q8_0 8.9 GB" in the pane, "13 GB · UD-Q3_K_XL" on Top Recommended, "UD-Q4_K_XL GGUF" chips in On this Mac's pane.
  - User mode: a plain version picker ("Recommended for this Mac · Balanced · 6 GB") under "Show details". Each version is labelled Smallest / Small / Balanced / High quality / Near original / Original, with its size and fit in words.
  - Power mode: the raw quant names, the format and the fit tooltip, open by default.
- **B4. Hugging Face task slugs as labels.** "text-generation" and "text-to-image" on Top Recommended. Fix: "Chat", "Images", "Video", "Speech", "3D".
- **B5. Tag soup on family rows.**
  - "Fast" uses the warning (amber) tone, which reads as a caution. Lowercase "audio" and "3d" add to it.
  - Fix: "Fast" becomes neutral, the kind uses `OUTPUT_LABEL` ("Audio", "3D") in its hue, and "1 on disk" becomes "On this Mac".
- **B6. A version row ignores a download of itself.** `06-downloading.png`: the 9B row still says "Download" while the header shows its bar. Fix: the bar on the row too (from A2).
- **B7. Storage speaks in folders.**
  - Names: rows are slugs ("gemma-4-e4b", "qwen3.5-4b-mtp") although the label is known ("Gemma 4 E4B").
  - Grouping: categories are raw folder names ("LLM", "Unsorted"), sorted by size together with "Engines & tools".
  - Fix (user mode): friendly names, categories named by what they make (Chat, Images, Video, Audio, 3D, Leftovers), and engines as one quiet "App engines and tools" line that Bobble manages.
  - Power mode: the folder tree, raw names, Copy path, Export, Change location.
- **B8. Sizes coloured like alarms.** Monospace bold red, yellow and green (16 GB in red, `10-storage.png`) read as errors. Fix: sizes in the body face, tabular, `--pd-text-secondary`. Colour belongs to the summary bar's categories, in the design language's hues.
- **B9. No picture of the disk.** A 6 px bar inside a 300 px card, with three mono numbers and a path. Fix: a macOS-style summary at the top: "61 GB available of 994 GB", a 12 px stacked bar (Chat teal, Images sun, Video/Audio/3D pink, Engines neutral, Other Mac files faint), and a legend with sizes.
- **B10. No recommendations.** Fix: a "Free up space" block.
  - Unfinished downloads and empty folders: "Safe to remove", with a one-click Remove that still confirms.
  - The largest models not used recently: "Remove…".
- **B11. The delete dialog is technical.** The title is a slug ("Delete gemma-4-e4b?") and it ends "A model an engine reaches through a link loses the link too."
  - Fix: "Remove Gemma 4 E4B?" with "5.9 GB moves to the Trash. You can download it again from Discover any time."
  - The link note moves to power mode. A model in use can't be removed, and the dialog says why.
- **B12. The inspector shouts.**
  - A solid red Delete is the loudest thing on the card. The size is 26 px mono orange. "4B · UD-Q4_K_XL · unsloth" sits under the name.
  - Fix: name and a plain line ("Chat model · added 40 days ago"), the size in the display step, then "Show in Finder" (quiet) and "Remove…" (outline danger). Repo, quant, files and path go to power mode.
- **B13. A path in user mode.** `~/Bobble/Models` on the summary card. It moves to power mode beside Change location.

### C. Layout and density

- **C1. On this Mac uses Discover's table** (Capabilities as icon blobs, a disabled button column). Fix: grouped rows (Chat / Images / Video / Audio / 3D) on the shared row anatomy (`pd-row-rest`): avatar, name, plain line, size, In use, Use, and ⋯ (Show in Storage, Remove…). The pinned detail pane sits beside it.
- **C2. Storage toolbar crowding.** A 260 px search, a Size/Recent/Name segment, Select and refresh on one row with no title. Fix: the summary leads. Search and Sort sit in the page's toolbar row. Select appears in power mode only.
- **C3. Storage width.** The tree is capped at 700 px plus a 300 px card, leaving a third of the window empty at 1440 px. Fix: summary full width, then list and inspector in the same proportions as Discover's list and pane.

### D. Interaction and input

- **D1.** Every hover on the page uses the same wash and radius: rows `--pd-bg-hover`, cards border-strong, buttons as in A4.
- **D2.** The family header and its Quick Download are separate hit targets with separate hover states. Hovering the button does not light the header.
- **D3.** The search placeholder says what it searches: "Search by name or what it makes".

### E. Failure and edge states

- **E1.** No model on this Mac: an empty state that says what to do ("Pick one in Discover and it downloads once"), with the way there as a button.
- **E2.** Search with no match on Recommended: words and a way out (A1).
- **E3.** Notes from Storage actions are sentences without paths in user mode.

### Structure

- **Text with nothing holding it:**
  - Storage's summary lines ("44 GB of models", "13 GB of engines & tools", "61 GB free on this disk") stack three differently weighted mono numbers with no grouping.
  - The detail pane's "Download" button floats between the name and an unlabelled quant box.
  - Fix: a summary block with a heading, a bar and a legend; and the pane as a header, a fit line, one action, then a "Version" section.
- **Nothing but cards:** Discover's More list is 27 identical bordered cards, each with an identical filled button. Searching (A1) and quieter tags (B5) help. The design language keeps the cards, so the change is in density and emphasis rather than shape.

---

## Feel and vibe

- Discover's header (Fraunces "Models", the tabs, the kind pills) feels like the rest of Bobble. It is the best part of the page.
- Top Recommended cards are handsome but read as a report, because of the HF slug tags and the quant names.
- The More list feels like a wall: twenty teal pills in a column pull the eye down the right edge instead of to the names.
- Storage feels like a different app: a developer's disk-usage tool with traffic-light numbers and a monospace path. It shares nothing with Connectors or Scheduled except the header.
- The delete dialog is good in shape, with a shared dialog anatomy and "Don't show again". Its words are the problem.
- On this Mac feels unfinished: two rows, a column of disabled buttons, and an eye icon in a circle.
- The download bar is lovely in isolation (thin, a hover card, the symmetric X). Losing it on remount makes the whole page feel unreliable.

## What is already better than the references

- The quant ordering (sort-is-the-recommendation, UD preference, the projector counted). Keep it, and only change the labels.
- Top Recommended picks one model per kind for this exact Mac. Neither LM Studio nor Ollama does this.
- The Trash-based removal with main-side guards (in use, outside our roots, the whole library). This is safer than LM Studio's delete.
- The shared dialog anatomy and "Don't show again".

## Not worth fixing

- The All view's Trending row and compact table columns. They only exist for people browsing Hugging Face, who are power users by choice.
- The download bar's blue (status-info) against the teal accent. It matches the task tray deliberately, and the tray is the other half of the same progress.

## What I could not judge

- Real Hugging Face latency and rate limits (stubbed here). That needs the live hub-polish probe on a network.
- How real libraries of 30+ models feel in Storage. The fixture has six. That needs a read-only run against a real `~/Bobble/Models` (`storage-look.mjs`).

---

## After: what was built, with evidence

I ran the same probe on the same stubbed Mac against the new build: `MODE=user|power THEME=dark|light PHASE=after node apps/desktop/tests/e2e/models-ux-look.mjs`. Images are in `after/` and numbers in `after/<mode>-<theme>-results.json`. Each row below holds in all four runs.

The `after/` images are shot on the current branch base, which brings the `@bobble/*` packages, ink sidebar icons, "3D", and the teal ring round the tray button. The `before/` images are from the older base, so their sidebar differs.

Every download bar (Discover's rows and pane, Top Recommended, the tray's download rows) is now the app's teal, `--pd-accent-primary`, matching the tray ring: in the colour grammar, teal means the app is at work. The track is the same teal thinned, and the stop X stays red.

### The user's four problems

| # | Problem | Before | After |
|---|---|---|---|
| 1 | Awkward snaps | Clicking a row on On this Mac turned the table into cards (40 px jump, `before/*-09-device-detail.png`). Content started at y 240 / 288 / 244 on Discover / On this Mac / Storage. Storage folders opened in one frame. A family card's biggest step in one frame was 39 px. | Selecting never changes the layout (0 px). Content starts at y 196 on every tab. Storage categories open over `--pd-duration-slow`, with a biggest step of 8 px. A family card's biggest step is 17–19 px. The pane fades its new model in, and notices open in place. Under reduced motion, everything opens in one frame (`reducedMotionOpen`). |
| 2 | A running download loses its bar | The bar was gone after Connectors → Models (`barAfterReturn: false`, `before/*-07-return.png`). A second click then said "A download is already running." (`before/user-dark-07b-second-click.png`). | The bar is back on the family card, the version row and the pane (`barAfterReturn: true`, `after/*-07-return.png`). Another model's Download now says "Qwen3.5 9B is downloading. One model downloads at a time, so this one can start when it finishes, or stop it first." (`after/*-07c-another-while-running.png`). |
| 3 | Search broken on Recommended | "kokoro" left 27 of 27 families. "zzzz" left 27, with no message (`before/*-03-search-recommended.png`). | "kokoro" leaves 1 and "video" leaves 2. "zzzz" leaves 0, with "Nothing in Recommended matches “zzzz”." and a Search all of Hugging Face button (`after/*-03*.png`). |
| 4 | Quick Download hover and hit target | On hover the colour stayed at the rest value, `rgb(0,166,166)`, with only opacity 0.9, and there was no press state. A click swapped the pane from Gemma 4 E4B to Qwen3.5 9B. | Hover moves to `oklab(0.707 …)` in dark and `oklab(0.486 …)` in light, with a 3 px accent halo. Press shows the active shade at 0.97 scale (`after/*-02-quick-hover.png`). After the click the pane stays on Gemma 4 E4B. The row header and the button are separate hit targets with separate hovers. |

### The work order, item by item

- **A1–A4:** see the table above.
- **A5 snaps:** see the table. All motion uses the `--pd-duration-*` tokens, which the theme collapses under reduced motion.
- **A6/A7 On this Mac:**
  - All five models on the disk are listed by kind (Chat, Images, Audio, 3D), with real sizes (Gemma is 5.9 GB, not 7.6).
  - "In use" marks the model that is serving.
  - Use switches the chat model, or opens the studio for the others.
  - The pane offers Show in Storage and Remove…
  - Images: `after/*-08-device.png`, `*-09-device-detail.png`, `*-09b-device-remove.png`.
- **A8:** a stale refusal clears on every tab change and on the next download.
- **B1–B4:**
  - The pane has one action.
  - The fit is in words: "Near original · 8.9 GB download · fits this Mac".
  - In user mode, quant names sit behind Show details (`after/user-*-05c-show-details.png`).
  - Top Recommended reads "Chat" and "Images", with no quant name.
- **B5/B6:**
  - "Fast" uses the neutral tone.
  - The kind label reads "Audio" or "3D".
  - "On this Mac" replaces "1 on disk".
  - A version row shows its own download bar.
- **B7–B13 Storage** (`after/*-10` to `*-13`):
  - A summary bar with a legend.
  - "Free up space": Clear for leftovers, Remove… for the largest model.
  - Everything grouped by what it makes, under friendly names, with sizes in the body face.
  - Engines as one quiet line.
  - The inspector sits in the pinned pane.
  - The dialog reads "Remove Gemma 4 E4B?".
- **C1–C3, D1–D3, E1–E3:** done as written above.

Two real races turned up along the way, both fixed in `state/llm-store.ts`. Each made the page show the wrong thing until something refreshed:

- A slow boot-time catalog read could land after a newer one and put a stale catalog back. A model on disk then showed "Download".
- A slow status read could land after a newer one and put "idle" back over a model that was serving.

Both reads are now last-asked-wins.

### What each mode shows

| | User mode | Power mode |
|---|---|---|
| Top Recommended | Name, size, "Chat"/"Images", one button | Adds the quant, and the Hugging Face task tag word for word |
| Model pane | A fit sentence with a quality word ("Balanced"), one action, and Show details for the version list | Raw quant names in the fit line, the version list always open with the format, the repo id, Copy id, and Open on Hugging Face |
| All (Hugging Face) table | Name, size, downloads, button | Adds the capabilities and likes columns, and the pipeline badge |
| On this Mac | What it does ("Chat · reads images") and when it was added | Adds the quants on disk and the engine. The pane adds quant, engine, repo, id and folder |
| Storage | Summary bar, Free up space, categories with friendly names, engines as one closed line, Show in Finder and Remove… | Adds the folder tree with raw names and its coloured monospace sizes (the user's 2026-09-13 spec, kept for the technical view), Size/Recent/Name sort, and Select for bulk Move to Trash and Export. Also Copy path, the models-folder path with Show in Finder, Change location… and Back to default. The inspector adds repo, build, folder, path and the link note |
| Remove dialog | What you lose and how to get it back | Adds the path and the engine-link note |
