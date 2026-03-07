const sampleRankings = [
  { name: "Candidate A", score: 92 },
  { name: "Candidate B", score: 86 },
  { name: "Candidate C", score: 79 }
];

function Rankings() {
  return (
    <section className="page">
      <h1>Candidate Rankings</h1>
      <p>Preview how top candidates might be ranked for a selected job.</p>
      <div className="card">
        <table className="table">
          <thead>
            <tr>
              <th>Candidate</th>
              <th>Match Score</th>
            </tr>
          </thead>
          <tbody>
            {sampleRankings.map((item) => (
              <tr key={item.name}>
                <td>{item.name}</td>
                <td>{item.score}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

export default Rankings;
