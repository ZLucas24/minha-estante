/** SHA-256 do PDF: identifica o livro, com o mesmo resultado em todo aparelho. */
export async function impressao(blob) {
  const d = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  return Array.from(new Uint8Array(d), (b) => b.toString(16).padStart(2, '0')).join('');
}
