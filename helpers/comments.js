let lastComment = null;

function parseComments(cfg) {
  return (cfg.commentRaw || "")
    .split("\n")
    .map(v => v.trim())
    .filter(Boolean);
}

function randomComment(list) {
  if (!list.length) return null;

  let text;
  do {
    text = list[Math.floor(Math.random() * list.length)];
  } while (text === lastComment && list.length > 1);

  lastComment = text;
  return text;
}

module.exports = {
  parseComments,
  randomComment,
};