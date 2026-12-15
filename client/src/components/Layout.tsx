import { Outlet } from "react-router-dom";

const Layout = () => {
  return (
    <div className="w-full h-full min-w-0 overflow-x-clip">
      <Outlet />
    </div>
  );
};

export default Layout;