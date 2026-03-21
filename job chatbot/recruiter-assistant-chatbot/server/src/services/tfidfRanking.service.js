const tokenize = (text) => {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((token) => token.length > 1);
};

const termFrequency = (tokens) => {
  const counts = new Map();
  const total = tokens.length || 1;

  for (const token of tokens) {
    counts.set(token, (counts.get(token) || 0) + 1);
  }

  const tf = new Map();
  for (const [term, count] of counts) {
    tf.set(term, count / total);
  }

  return tf;
};

const cosineSimilarity = (a, b) => {
  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (const value of a.values()) {
    normA += value * value;
  }

  for (const value of b.values()) {
    normB += value * value;
  }

  for (const [term, valueA] of a) {
    const valueB = b.get(term) || 0;
    dot += valueA * valueB;
  }

  if (!normA || !normB) {
    return 0;
  }

  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
};

const buildTfidfVectors = (documents) => {
  const tokenizedDocs = documents.map((doc) => tokenize(doc || ""));
  const totalDocs = tokenizedDocs.length;
  const docFrequency = new Map();

  for (const tokens of tokenizedDocs) {
    const uniqueTerms = new Set(tokens);
    for (const term of uniqueTerms) {
      docFrequency.set(term, (docFrequency.get(term) || 0) + 1);
    }
  }

  return tokenizedDocs.map((tokens) => {
    const tf = termFrequency(tokens);
    const tfidf = new Map();

    for (const [term, termTf] of tf) {
      const df = docFrequency.get(term) || 0;
      const idf = Math.log((totalDocs + 1) / (df + 1)) + 1;
      tfidf.set(term, termTf * idf);
    }

    return tfidf;
  });
};

export const rankCandidatesWithTfidf = (jobDescription, candidates) => {
  const documents = [jobDescription, ...candidates.map((candidate) => candidate.extractedText || "")];
  const tfidfVectors = buildTfidfVectors(documents);
  const jobVector = tfidfVectors[0];

  const ranked = candidates.map((candidate, index) => {
    const candidateVector = tfidfVectors[index + 1];
    const score = cosineSimilarity(jobVector, candidateVector);

    return {
      candidate,
      similarityScore: Number(score.toFixed(6)),
    };
  });

  ranked.sort((a, b) => b.similarityScore - a.similarityScore);

  return ranked.map((item, index) => ({
    ...item,
    rankingPosition: index + 1,
  }));
};


