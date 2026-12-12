// Усі налаштування застосунку в одному місці.
export const CONFIG = {
  baseUrl: "http://127.0.0.1:11434/v1", // не localhost: у Windows він спершу пробує IPv6 і додає до 2 с
  model: "deadliner",               // створюється з Modelfile: там задано й довжину контексту (num_ctx)
  contextTokens: 8192,              // має збігатися з num_ctx у Modelfile

  // Витяг завдань: потрібна точність і повторюваність, а не різноманіття.
  extract: { temperature: 0, seed: 1, max_tokens: 2000 },
  // План роботи: звичайний текст, трохи варіативності робить його живішим.
  plan: { temperature: 0.4, max_tokens: 500 },

  firstTokenTimeoutMs: 180_000,     // включає перше завантаження моделі в памʼять
  idleTimeoutMs: 30_000,
};
