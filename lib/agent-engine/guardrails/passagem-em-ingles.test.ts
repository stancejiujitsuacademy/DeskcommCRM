import { describe, expect, it } from "vitest";

import { detectHumanHandoffPromise, detectHumanPromise } from "./human-promise";

describe("passagem para humano anunciada em inglês e espanhol", () => {
  it.each([
    "Thanks for confirming, Carlos! I've asked a member of our team to help get Julia booked in, and they'll be in touch with you shortly.",
    "Thanks! I've asked a member of our team to reply to you here. They'll be in touch as soon as they can.",
    "I’ll ask someone to sort this out for you.",
    "I've passed your request to the team.",
    "Someone from our team will reply.",
    "A member of our team will be in touch shortly.",
    "He pedido a nuestro equipo que te responda.",
    "Alguien del equipo se pondrá en contacto contigo.",
  ])("pega: %s", (t) => {
    expect(detectHumanHandoffPromise(t)).toBe(true);
    expect(detectHumanPromise(t)).toBe(true);
  });

  it.each([
    "Would you like me to pass this to the team?",
    "Our team will be there on the day to help her settle in.",
    "Our team is friendly and welcomes all beginners.",
    "Julia's date of birth makes her 8 years old, could you double-check it?",
    "Just ask at the front desk for someone when you arrive.",
    "¿Quieres que te pase con el equipo?",
  ])("deixa passar: %s", (t) => {
    expect(detectHumanHandoffPromise(t)).toBe(false);
  });
});
