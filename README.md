# LifeVerse

LifeVerse is being built in small, verifiable stages. The repository initially
contained only the product prompt. The application foundation now includes
Indonesian/English settings and a 3D character movement test.

## Run locally

```sh
npm install
npm run dev
```

`npm run build` performs the TypeScript check and creates a production build.

## Current scope

- Responsive settings screen with Indonesian and English UI.
- Language changes apply immediately and persist in local storage.
- The selected language is also reflected in the document language and title.
- A locally bundled, clearly human-shaped Quaternius character (CC0), with a
  procedural, rotation-only gait, keyboard/touch movement, sprint, and a
  camera that follows the player without cross-rig animation deformation.
- Movement and facing share the camera's orbit direction; dragging orbits the
  view, mouse-wheel and pinch gestures zoom, and the camera stays synchronized
  with movement.
- A model attribution file is included at `public/assets/ATTRIBUTION.txt`.
- A Yogyakarta city slice is generated from 40 real OSM road ways and 220
  building footprints, with collision boundaries and a 7x7 SRTM 90m elevation
  grid. Roads are built from mapped alignments and lane counts, with markings
  for one- and two-way roads; mapped asphalt paths share the road material.
  Roads, sidewalks, and curbs follow the terrain mesh elevation. Sidewalks
  stop at building footprints, intersecting road surfaces, and duplicate
  sidewalk strips; they transition down toward street level at junctions.
  Curbs follow terrain slopes and open at road crossings. Player footing
  follows the resulting road and sidewalk surfaces.
- Mapped OSM buildings use 36 original procedural
  architectural designs across 12 Indonesian and urban building styles:
  shophouses, warungs, kampung houses, joglo houses, villas, apartments,
  offices, schools, hotels, warehouses, hospitals, and mosques. Variation,
  facade openings, roof forms, windows, columns, balconies, and roller doors
  are combined with existing CC0 PBR textures and instanced meshes. Buildings
  are oriented against both their parcel edges and nearby roads, then scaled
  down to fit their actual footprint. Polygon-boundary, road-clearance, and
  inter-building checks prevent structures from spilling into streets or
  colliding; footprints too narrow or overlapped to fit safely are skipped.
  Tags are used when present; generic OSM footprints are classified
  heuristically, not presented as verified land-use data. These are exterior
  models: interactive doors and accessible furnished interiors are not
  implemented.
- OSM and elevation attribution is shown in-game and recorded in
  `public/map/ATTRIBUTION.txt`. Texture and HDR attribution is recorded in
  `public/assets/ATTRIBUTION.txt`.
- Building heights use OSM height/floor tags where present; missing heights
  are estimated for this prototype and are not represented as surveyed values.
- The current scene is a Yogyakarta map slice, not a complete city, rural
  region, or open-world environment. No production-ready game system is
  presented as complete.

## Implementation stages

1. **Foundation:** application shell, settings, localization, project tooling,
   and the initial character-control test.
2. **3D world:** expand the real-map slice with validated environment assets,
   accessible interiors and door interactions, streaming, and device profiling.
3. **Gameplay:** add vehicles, interactions, NPCs, inventory, jobs, property,
   and economy in independently testable slices.
4. **Life systems:** add phone/GPS, shops, needs, weather, businesses, and
   other world activities.
5. **Online and persistence:** add save/load and a staged multiplayer
   architecture.
6. **Optimization:** profile and validate performance on representative
   mobile devices before claiming device support.

Do not replace missing licensed assets with primitive stand-ins or claim a
feature is complete before it has been integrated and tested.

See [PROJECT_STATUS.md](./PROJECT_STATUS.md) for the current phase and next
validation steps.
