// Hook Node : redirige js/vendor.js vers la simulation, sans copier le projet (les tests importent les VRAIS fichiers)
export async function resolve(specifier, context, next) {
  if (specifier.endsWith('/vendor.js') || specifier === './vendor.js') return { url: new URL('./vendor.shim.mjs', import.meta.url).href, shortCircuit: true };
  return next(specifier, context);
}
