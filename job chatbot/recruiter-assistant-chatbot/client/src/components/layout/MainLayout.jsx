import { Outlet } from "react-router-dom";
import Navbar from "./Navbar.jsx";

// Main layout shared by all app pages except login.
function MainLayout() {
  return (
    <div>
      <Navbar />
      <main className="main-content">
        <Outlet />
      </main>
    </div>
  );
}

export default MainLayout;
