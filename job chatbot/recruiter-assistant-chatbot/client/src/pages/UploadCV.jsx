import { useState } from "react";

function UploadCV() {
  const [fileName, setFileName] = useState("No file selected");

  const handleFileChange = (event) => {
    const file = event.target.files?.[0];
    setFileName(file ? file.name : "No file selected");
  };

  const handleUpload = (event) => {
    event.preventDefault();
    alert("Upload CV placeholder submitted");
  };

  return (
    <section className="page">
      <h1>Upload Candidate CV</h1>
      <p>Upload resumes to begin extraction and ranking in future versions.</p>
      <form onSubmit={handleUpload} className="form card">
        <label>
          Select CV (PDF/DOC)
          <input type="file" onChange={handleFileChange} />
        </label>

        <p className="muted">Selected: {fileName}</p>

        <button type="submit">Upload</button>
      </form>
    </section>
  );
}

export default UploadCV;
