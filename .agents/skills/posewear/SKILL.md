---
name: posewear
description: Discover and select visual library materials using the five-tool, library-scoped MCP interface.
---

1. Use get_catalog when the library is unknown: 4 groups contain 12 libraries. Groups are navigation, not filter categories. Require library on every later call. If the user says pose image choose pose directly. If only P002 is given and no library context, ask which library.
2. Use get_library({library}) to discover valid filter fields/values/counts for that library. Pose/depth have series/category/angle; clothing category/color/garment; portraits type/hair_length/hairstyle; expressions emotion/intensity; hair category/variant. Tags are separate original keywords/upload tags. Do not guess values or reinterpret all properties as tags.
3. Use list_materials({library,filters,number,keyword,source,page_size,cursor}). Filters AND between fields, OR inside arrays. number is an EXACT display-number lookup and can be ambiguous: P002 repeats across pose series. Return candidate series/names and ask or show candidates; never select the first silently. Stable identity is library+material_id. The next_cursor requires identical other arguments.
4. Use get_material({library,material_id}) for full text, attributes and all actual views and URLs. P002 is not a material_id unless it really is the returned exact ID. Each view has view_id, label and kind (angle, variant, image); missing pictures stay absent, arrays can differ between libraries. Never use numeric indices. Hair colors are variants, not camera angles.
5. Use view_images({items:[{library,material_id,view_id}],detail:"preview"}) to see actual pixels. One item is a single image, 2–6 a numbered sheet; different views of the same material are permitted. Copy the material-specific view_id, or omit it for explicitly reported default. high only increases single-image detail. List and detail responses have no image pixels. Failed cells retain numbers. Keep stable IDs after choosing; contact-sheet numbers are temporary.

Compose any final prompt from the material descriptions yourself; no compose tool exists. HTTP requires administrator Token. Private URLs expire in15 minutes. Do not pass Token to external image hosts. Do not infer visual labels from metadata without looking. This is a read-only integration; uploads and mutations use administrator web UI.
