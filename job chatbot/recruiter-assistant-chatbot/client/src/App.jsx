import { Navigate, Route, Routes } from "react-router-dom";
import MainLayout from "./components/layout/MainLayout.jsx";
import Login from "./pages/Login.jsx";
import Register from "./pages/Register.jsx";
import Dashboard from "./pages/Dashboard.jsx";
import CreateJob from "./pages/CreateJob.jsx";
import UploadCV from "./pages/UploadCV.jsx";
import Rankings from "./pages/Rankings.jsx";
import Chatbot from "./pages/Chatbot.jsx";

function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />

      <Route path="/" element={<MainLayout />}>
        <Route index element={<Dashboard />} />
        <Route path="create-job" element={<CreateJob />} />
        <Route path="upload-cv" element={<UploadCV />} />
        <Route path="rankings" element={<Rankings />} />
        <Route path="chatbot" element={<Chatbot />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default App;
