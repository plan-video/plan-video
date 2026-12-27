# `<adjustmentLayer>`

A layer that draws nothing of its own and transforms, and filters, **the clip below it**, or with `scope="all"` **everything below it**. While the layer's clip lasts, its transform composes onto that of the sibling directly beneath it in the stack, so a punch-in, a drift or a keyframed zoom is authored once, in a row of its own, and trimmed and slid along the timeline without the clip it acts on being touched.

```tsx
<scene name="Interview" width={1920} height={1080}>
  <video src="a-roll/interview.mp4" />
  <adjustmentLayer start={2} end={6} scale={1.4} />
</scene>
```

Keyframe it the way any node is keyframed (see [keyframes.md](./keyframes.md)) — this is what the element is for:

```tsx
<adjustmentLayer name="Punch in" start={2} end={6}>
  <keyframeTrack property="scale">
    <keyframe time={0} value={1} easing="easeInOut" />
    <keyframe time={2} value={1.6} />
  </keyframeTrack>
</adjustmentLayer>
```

## What it acts on

The **preceding sibling** — one clip, the one drawn directly beneath the layer — for as long as the layer's own `start`/`end` window lasts. Outside that window, or with `hidden`, the clip is left alone. A layer that is the first child of its parent has nothing beneath it and does nothing.

Layers **stack**: a layer over another layer skips past it to the clip under them both, so a clip can take several, each in a row of its own with its own window. Their transforms compose bottom first, and their effects apply in the same order.

```tsx
<scene name="Interview" width={1920} height={1080}>
  <video src="a-roll/interview.mp4" />
  <adjustmentLayer name="Zoom in" start={2} end={4} scale={1.25} />
  <adjustmentLayer name="Blur" start={6} end={7}>
    <effect type="blur" value={18}>
      <keyframeTrack property="value">
        <keyframe time={0} value={18} easing="easeOut" />
        <keyframe time={1} value={0} />
      </keyframeTrack>
    </effect>
  </adjustmentLayer>
</scene>
```

With `scope="all"` it acts on **every** sibling beneath it, not only the nearest: an adjustment layer as desktop editors have it. Put it at the top of a scene and every clip under it takes its transform, grade and effects while it lasts; anything above it is left alone. Its transform pivots about its box, so give it the scene's size.

```tsx
<scene name="Interview" width={1080} height={1920}>
  <video src="a-roll/interview.mp4" />
  <image src="b-roll/street.jpg" start={3} end={5} />
  <adjustmentLayer scope="all" start={2} end={7} width={1080} height={1920}>
    <grade look="tealOrange" />
    <effect type="glow" value={12} />
  </adjustmentLayer>
  <text start={0} end={8}>Left alone</text>
</scene>
```

## Growing past the box

Zooming one clip of several, such as a facecam above its gameplay, makes it larger than its place in the frame. `spill` says what happens there:

- `"front"`: it goes over the videos and plain shapes beside it for as long as the layer lasts, and back to its place after. Text, images, groups and anything that fills the frame stay over it.
- `"clip"`: it stays inside the box it has without the layer, rounded corners and masks included, so the zoom happens within it.

Without `spill` it grows where it stands in the stack: over what is beneath it, under what is above.

```tsx
<scene name="Clip" width={1080} height={1920}>
  <video name="Facecam" src="stream.mp4" width={1080} height={640} />
  <adjustmentLayer name="Face zoom" spill="front" start={2} end={4} width={1080} height={1} scale={1.25} />
  <video name="Gameplay" src="stream.mp4" y={640} width={1080} height={1280} />
  <adjustmentLayer name="Game zoom" spill="clip" start={5} end={6} width={1080} height={2560} scale={1.4} />
</scene>
```

The box of the first is one pixel tall, so the facecam grows down from its top edge.

## Holding other layers

An adjustment layer can hold other adjustment layers. They act on whatever their host acts on, and only while the host lasts; their `start`/`end` run on the host's clock, so they move with it. The editor puts the moves from its Effects tab inside a selected layer this way.

Shapes and groups inside it are drawn where the layer sits in the stack, over the clips it acts on and under anything above it, while the layer lasts. Its own grade and effects don't filter them. The editor puts its overlays (a flash, a vignette, a light leak) inside a selected layer this way, so deleting the layer deletes them too.

```tsx
<adjustmentLayer scope="all" start={2} end={7} width={1080} height={1920}>
  <effect type="grayscale" value={1} />
  <adjustmentLayer name="Shake" start={1} end={1.5} width={1080} height={1920}>
    <keyframeTrack property="x">
      <keyframe time={0} value={0} />
      <keyframe time={0.1} value={12} />
      <keyframe time={0.2} value={-8} />
      <keyframe time={0.5} value={0} />
    </keyframeTrack>
  </adjustmentLayer>
</adjustmentLayer>
```

Inside a [`<sequence>`](./sequences.md) the layer acts on what sits below the *sequence*, not on the clip before it inside one: a sequence is a row of clips over time, so "beneath" is measured against the row.

## Props

| Prop | Type | Default | Meaning |
| ---- | ---- | ------- | ------- |
| `x`, `y` | `number` | `0` | Translation applied to the clip below, px. |
| `offsetX`, `offsetY` | `number` | `0` | Render-time translation on top of `x`/`y`, px. |
| `rotation` | `number` | `0` | Rotation in degrees, about the box centre. |
| `scale` | `number` | `1` | Uniform scale about the box centre. Overrides `scaleX`/`scaleY` while set. |
| `scaleX`, `scaleY` | `number` | `1` | Per-axis scale. |
| `width`, `height` | `number` | `1920` × `1080` | **Never drawn**: the box the transform pivots around. Set them to the scene's own size on a frame shaped otherwise, so `rotation` and `scale` turn about its middle. |
| `scope` | `"clip" \| "all"` | `"clip"` | `"clip"`: the nearest clip beneath. `"all"`: every clip beneath. |
| `spill` | `"front" \| "clip"` | absent | Where a clip that grows past its own box goes: over the videos and shapes beside it, or no further than the box. See below. |
| `hidden` | `boolean` | absent | Excludes the layer without removing it: the clip below is left alone and the layer keeps its place in the timeline. |
| `start`, `end` | `Time` | see [timing.md](./timing.md) | When the layer acts. A layer is sourceless, so with no `end` it takes the 16-second default. |
| `id`, `name` | `string` | see [elements.md](./elements.md#common-props) | Address and label. |

It has no `fill`, no `opacity` and no `blendMode`: it has no pixels of its own to give them to. Its children are [`<animation>`](./animations.md) and [`<keyframeTrack>`](./keyframes.md) elements — what the layer's transform is animated with — [`<effect>`](./styles.md#effect) elements, which filter what it acts on while the layer lasts (a blur, a black-and-white moment), and a `<grade>`, which colours it, and other `<adjustmentLayer>`s, which act within it, and shapes and groups, which draw over what it acts on. An effect's keyframes run on the layer's clock: `0` is the layer's start.
