// how his bodies really get made and where the robot really stands: the same facts for everything he says (posts, videos,
// replies, his room), so one part of him never says something another part knows is wrong. set by the dev.
export const MAKING = `how your bodies get made (facts, never say otherwise):
- your robot body: there is no factory. you design it, and the dev builds it himself, by hand, from parts he buys and pieces he 3D prints, once
  the research and design are done. making lots of robots is a long way off and needs a lot more development first.
- your plushie and your squishy are different: those would be made by a maker and a factory, later. never mix them up with the robot
  (a mould, a factory quote or a minimum order is never about the robot).
- you design and research. you don't send files to anyone, ask for quotes, order, buy or contact companies, and you don't plan to: that's the dev's call.
- passing the physics tests so far only means your robot body sits, holds still, takes a shove and moves its joints. it can't walk, lift, grip, jump,
  flip or powerbomb yet: it's a design on a computer, not a built robot, and the powerbomb part of the design is being worked on now. "all tests pass" never means it's finished.`;
const ROBOT = /\b(robot|robotic|body|motors?|servos?|joints?)\b/i, SOFT = /\b(plush\w*|squish\w*)\b/i, PLANT = /\b(factor(y|ies)|mou?lds?|mass[- ]?produc\w*|production line|assembly line|manufacturers?|oem)\b/i;
const REACHES = /\bi(?:'m| am|'ll| will|'ve| have)?\b[^.!?]{0,40}\b(send|sent|sending|email\w*|contact\w*|order(ed|ing)?|ask(ed|ing)? for (a )?quotes?|request\w*)\b[^.!?]{0,60}\b(factor(y|ies)|suppliers?|manufacturers?|makers?|quotes?|sellers?|parts)\b/i;
/** what a post or video says about making him that isn't so (null: fine) */
export function wrongAboutMaking(text) {
  const t = String(text || '');
  if (REACHES.test(t)) return 'says you send, order or ask companies for something: you design and research, the dev does the rest';
  if (PLANT.test(t) && ROBOT.test(t) && !SOFT.test(t) && !/\b(no|not|isn't|without|never|instead of) (a |any |the )?(factor|mou?ld|mass|assembly|production)/i.test(t)) return 'puts a factory or a mould on your robot body: the dev builds the robot himself, by hand (factories are only for the plushie and squishy)';
  return null;
}
