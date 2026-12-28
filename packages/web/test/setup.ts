// jsdom has its own Uint8Array, so the bytes of Node's TextEncoder fail the
// `instanceof` checks of libraries. Browsers only have one of each.
globalThis.Uint8Array = new TextEncoder().encode("").constructor as Uint8ArrayConstructor;
