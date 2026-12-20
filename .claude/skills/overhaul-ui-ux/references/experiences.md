# Expressive experiences and creative direction

## Choose a concept from the subject

Start with a sentence about what an interaction reveals. A speaker assembly explains sound isolation. A movable comparison shows how a photograph was restored. Type responding to a pointer expresses a playful identity. Pick a focal interaction per narrative beat. Keep text, pricing, forms, and onward navigation usable in the first render. Select an effect where its still frame already works as a composition.

Use actual supplied product geometry, layered imagery or source artwork when fidelity matters. If layers or dimensions are missing, choose an honest cutaway, a labeled sequence or a clear illustrative concept and document any limitation. A product claim needs real evidence. Match motion, camera, material, scale, crop, typography and color to the brief.

## Product and story

### Exploded product on scroll

- Set a fixed camera and stable hero silhouette or a deliberate camera path. Save each part’s local rest transform, pivot, outward vector and separation distance. Drive one reversible timeline from actual section progress. Begin assembled, separate in a legible order, pause for annotation, then reassemble exactly to saved transforms. Derive transforms from progress on every frame to avoid accumulated drift.
- Example mapping for progress p from 0 to 1. Separate between 0.10 and 0.42, hold until 0.72, reassemble through 0.95. Use eased interpolation. Keep air between layers and prevent intersections. Project anchor positions into screen space each frame, avoid crossing leader lines and move labels to a stable list at narrow widths.
- Provide next/previous parts or an indexed parts list for direct access. Release the scroll pin predictably on both ends. Avoid intercepting normal page scroll. Test reversing halfway, jumping to an anchor, resizing during the pin and returning through history. Use a static annotated exploded image and plain-text parts list where interactive rendering is unavailable.

### Before-and-after hero

Align two genuine states in a single coordinate system. Drive the clip boundary and handle from the same normalized amount. Compute p = clamp((pointerX − left) / width, 0, 1), then adapt direction for RTL if the content requires it. Recompute dimensions on resize. Provide a properly named range control, value text describing the revealed portion, arrow/Home/End operation, labeled before/after endpoints and tap-to-set or preset buttons. Keep essential links outside the visual comparison. If scripts or gestures are unavailable, show both states with explicit captions. Check both endpoints for accurate labels, touch scroll and unclipped keyboard focus.

### Distortion between linked sections

Create a small transition zone with overlapping visual layers, one transition progress and a displacement field. Scale ripple amplitude with sin(πp) so both endpoints return to full sharpness. Keep body copy and link hit testing on the live page. Use a feathered mask or plain cut on low-end devices. Keep semantic links, browser navigation, selection and back/forward behavior intact. Cancel cleanly when the direction reverses or an anchor takes the user elsewhere.

### Spotlight reveal

Prepare a coherent base design with an aligned visual alternate. Use a radial mask around a bounded point, update at most once per frame and ease toward the pointer only when it adds useful weight. On touch or keyboard, offer an explicit “Show alternate view” toggle. Retain a single semantic reading order. If the second layer carries a real claim or feature, provide direct access to it. Check keyboard, dark theme contrast and hover loss.

## Particles and material

### Particle portrait

Use the permitted portrait as a source texture. Sample the visible region on a controlled grid or with weighted density. Attach color, rest position, seeded depth and per-point phase to persistent buffers. Use meaningful depth data when geometry is important. A sampled photograph with authored depth remains a stylized interpretation. Preserve the face’s landmarks and a recognizable silhouette at rest.

Project the pointer to the same coordinate space, apply a bounded falloff within a local radius, then use damping to return points to their rest positions. Batch points with a shader or instancing and avoid per-frame allocation. Scale density from measured cost. Provide a still portrait, meaningful alternative text and a direct path to the underlying content. Handle high pixel density, pointer exit, orientation changes and graphics-context loss.

### Dithering explosion

Quantize luminance using a stable ordered or seeded pattern. Give each sample a persistent position and direction. Interpolate between original image, coherent dot field and stretched particles as the section progresses. Align streak direction with the motion field, clamp velocity contributions and return to a clean settled frame. Keep contrast changes below flashing thresholds. Supply still artwork or a discrete swap for reduced motion. Verify reversing the scroll produces the same pose at the same progress.

## Type with personality

| Direction | Construction | Keep it readable |
| --- | --- | --- |
| Magnetic type | Measure glyph or word bounds once after fonts settle. Within a radius use displacement proportional to (1 − distance/radius)². Normalize direction with a zero-distance guard. Spring back on leave. | Keep real text selectable and stable. Move only the visual layer. Use whole words for connected scripts. |
| Gravity headline | Store final resting baselines. Simulate short bounded falls, collision with the baseline, low restitution and quick damping. If directly manipulable, allow reset and keyboard equivalents. | Keep an immediate static copy for accessibility and reduced motion. Cap simulation steps, settle quickly and freeze at rest. |
| Split-flap headline | Use a fixed-height slot with top and bottom halves, a shared hinge, consistent perspective and a timed handoff at the midpoint. Animate the outgoing upper flap toward edge-on and settle the incoming lower flap. | Resolve quickly to the final word. Update one accessible text node. Size for the widest localized word. Provide controls for repeating content. |
| Scramble | Resolve decorative symbols toward a final phrase with stable geometry, preserving word structure. | Keep functional codes, prices and instructions exact. A static phrase carries the same meaning. |

## Implementation budget

Start with the cheapest layer that delivers the effect. Prefer CSS masks and transforms for a simple wipe. Use a scroll timeline or existing library for reversible sequencing. Use canvas or WebGL for genuinely large point fields or 3D. Dynamically activate heavy work near its scene and keep an already visible poster in place. Avoid initialization that blocks the first usable frame.

Observe frame timings on target hardware. Reduce pixel ratio and particle density before sacrificing legibility or input responsiveness. Keep only one active animation loop per scene, stop it offscreen or when hidden, and release observers, captures, textures, materials and buffers on teardown. Verify repeated navigation, reduced motion, missing assets, disabled GPU acceleration and a stalled network. If the effect causes task regressions, ship the simpler version.
