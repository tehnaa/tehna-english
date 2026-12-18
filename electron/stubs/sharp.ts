// transformers imports sharp for images; the voice never reads an image.
export default function sharp(): never {
  throw new Error('Images are not supported here')
}
