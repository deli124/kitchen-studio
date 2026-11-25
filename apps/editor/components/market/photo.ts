/** A phone photo, small enough to keep and to show quickly: at most 1600 px a side, as a JPEG. */
export async function shrinkPhoto(file: Blob, side = 1600): Promise<Blob> {
  const bitmap = await createImageBitmap(file)
  const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const context = canvas.getContext('2d')!
  // A cut-out on a transparent ground would turn black in a JPEG.
  context.fillStyle = '#fff'
  context.fillRect(0, 0, canvas.width, canvas.height)
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new Error('No picture'))),
      'image/jpeg',
      0.86,
    ),
  )
}

/**
 * A box of the product's real size with its photo on the front, as a GLB. Not a scan: it shows
 * where the thing stands and how much room it takes until a real model is made.
 * Sizes are in metres; the box stands on the floor, centred.
 */
export async function boxModel(
  photo: Blob,
  width: number,
  height: number,
  depth: number,
): Promise<Blob> {
  const [THREE, { GLTFExporter }] = await Promise.all([
    import('three'),
    import('three/addons/exporters/GLTFExporter.js'),
  ])
  const bitmap = await createImageBitmap(photo)
  const side = Math.min(1024, Math.max(bitmap.width, bitmap.height))
  const scale = side / Math.max(bitmap.width, bitmap.height)
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  context.drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close()
  // The other five sides take the photo's average colour, so the box reads as one thing.
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height)
  const sum = [0, 0, 0]
  for (let i = 0; i < data.length; i += 4 * 16) for (let c = 0; c < 3; c++) sum[c]! += data[i + c]!
  const count = Math.ceil(data.length / (4 * 16))
  const plain = new THREE.MeshStandardMaterial({
    color: new THREE.Color(sum[0]! / count / 255, sum[1]! / count / 255, sum[2]! / count / 255),
    roughness: 0.8,
  })
  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  const front = new THREE.MeshStandardMaterial({ map: texture, roughness: 0.8 })
  const geometry = new THREE.BoxGeometry(width, height, Math.max(depth, 0.01))
  geometry.translate(0, height / 2, 0)
  // Faces in order: +x, -x, +y, -y, +z (the front), -z.
  const mesh = new THREE.Mesh(geometry, [plain, plain, plain, plain, front, plain])
  const scene = new THREE.Scene()
  scene.add(mesh)
  const glb = (await new GLTFExporter().parseAsync(scene, { binary: true })) as ArrayBuffer
  geometry.dispose()
  texture.dispose()
  return new Blob([glb], { type: 'model/gltf-binary' })
}
