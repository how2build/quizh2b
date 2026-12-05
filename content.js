const SAMPLE = `{
  "title": "Sample: General science",
  "items": [
    { "question": "Which planet is known as the Red Planet?", "answer": "Mars", "wrong": ["Venus", "Jupiter", "Mercury"] },
    { "question": "What gas do plants take in for photosynthesis?", "answer": "Carbon dioxide", "accept": ["CO2"], "wrong": ["Oxygen", "Nitrogen", "Helium"] },
    { "question": "What is the chemical formula of water?", "answer": "H2O", "wrong": ["CO2", "O2", "NaCl"] },
    { "question": "Which part of the cell holds most of its DNA?", "answer": "Nucleus", "wrong": ["Ribosome", "Cell membrane", "Vacuole"] },
    { "question": "What force pulls objects toward the Earth?", "answer": "Gravity", "wrong": ["Friction", "Magnetism", "Tension"] }
  ]
}`;
const AI_RULES = `You are making a reviewer file for a quiz app called quizh2b.
I will give you a questionnaire, answer key or study notes, either pasted below or attached to this message.

Reply with ONE code block containing valid JSON in exactly this shape:

{
  "format": "quizh2b",
  "version": 1,
  "title": "Short subject name",
  "items": [
    {
      "question": "A clear question that makes sense on its own",
      "answer": "The one correct answer, kept short",
      "accept": ["other spellings or short forms that are also correct"],
      "wrong": ["believable wrong choice", "another", "another"],
      "variants": ["the same question asked in different words"],
      "explanation": "One sentence on why the answer is correct"
    }
  ]
}

Rules:
1. "question" and "answer" are required text. The other item fields are optional but please fill them.
2. If I give an answer key, copy its answers exactly. Do not change them. If you think one is wrong or one is missing, tell me outside the code block and do not guess.
3. Include every question I give you. If I give only notes, write one item for each important fact.
4. Give 3 "wrong" choices that are clearly wrong but believable, in the same style and length as the answer.
5. Give 1 or 2 "variants". Each must have the same answer as the question.
6. Questions must not depend on a list of letters (A, B, C) or on "the above". If my questionnaire has choices, put the correct choice's text in "answer" and the others in "wrong".
7. For true or false questions, set "answer" to "True" or "False".
8. Put every item in this one reply, however many there are. Do not stop early and do not ask me to request a next part. Keep each field short so that everything fits.
`;
const AI_PROMPT = AI_RULES + "\nMy material:\n";

// What to tell the AI about a file that could not be read here and has to be attached in the chat.
const ATTACH_NOTE = {
  picture: "a picture. Read all the text, tables and diagrams in it, handwriting included.",
  audio: "an audio recording. Listen to it and use what is said or taught in it.",
  video: "a video. Watch and listen to it and use what is said, shown or taught in it.",
  pdf: "a PDF that could not be read as text, probably scanned pages. Read the pages as pictures.",
};
// One prompt for any mix of files. Text that was read goes in whole, never in parts.
function aiPrompt(files) {
  const read = files.filter((f) => f.text), left = files.filter((f) => !f.text);
  let out = AI_RULES;
  if (left.length) {
    out += `\nMy material includes ${left.length === 1 ? "this file, attached" : left.length + " files, attached"} to this message:\n`
      + left.map((f) => `- "${f.name}": ${ATTACH_NOTE[f.kind] || "a file. Open it and use everything in it."}`).join("\n")
      + "\nIf you cannot open a file type, say which one and what I should send instead (its text or a transcript, for example). Never invent questions from a file name.\n";
  }
  if (read.length === 1 && !left.length) return out + "\nMy material:\n" + read[0].text;
  if (read.length) {
    out += `\nMy material, pasted here as text${read.length > 1 ? " from " + read.length + " files" : ""}:\n`;
    out += read.map((f) => (read.length > 1 ? `\n=== ${f.name} ===\n` : "") + f.text).join("\n");
  }
  return out;
}
