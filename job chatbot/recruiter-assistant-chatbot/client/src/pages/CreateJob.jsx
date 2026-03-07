import { useState } from "react";

function CreateJob() {
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");

  const handleSubmit = (event) => {
    event.preventDefault();
    alert("Create Job placeholder submitted");
    setTitle("");
    setDescription("");
  };

  return (
    <section className="page">
      <h1>Create Job Description</h1>
      <p>Add job details and required skills for candidate matching.</p>
      <form onSubmit={handleSubmit} className="form card">
        <label>
          Job Title
          <input value={title} onChange={(e) => setTitle(e.target.value)} required />
        </label>

        <label>
          Job Description
          <textarea
            rows="6"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            required
          />
        </label>

        <button type="submit">Save Job</button>
      </form>
    </section>
  );
}

export default CreateJob;
