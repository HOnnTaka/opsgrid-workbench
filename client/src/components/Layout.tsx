import { Outlet } from "react-router-dom";

const Layout = () => {
  return (
    <div className="w-full h-screen h-dvh min-w-0 overflow-x-clip">
      <Outlet />
    </div>
  );
};

export default Layout;