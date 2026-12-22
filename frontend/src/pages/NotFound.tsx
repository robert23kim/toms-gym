import { Link, useLocation } from "react-router-dom";
import { useEffect } from "react";
import Layout from "../components/Layout";
import { Marked } from "../components/brand/Wordmark";

const NotFound = () => {
  const location = useLocation();

  useEffect(() => {
    console.error(
      "404 Error: User attempted to access non-existent route:",
      location.pathname
    );
  }, [location.pathname]);

  return (
    <Layout>
      <div className="max-w-md py-10">
        <p className="text-xs uppercase tracking-widest text-muted-foreground mb-3">404</p>
        <h1 className="font-display font-black text-[52px] leading-[1.02] text-balance mb-4">
          <Marked text="Nobody’s in this room." />
        </h1>
        <p className="text-muted-foreground mb-8">There’s no page at {location.pathname}.</p>
        <Link
          to="/"
          className="inline-flex items-center justify-center min-h-[44px] px-6 rounded-lg bg-primary text-primary-foreground font-semibold hover:bg-primary/90"
        >
          Go home
        </Link>
      </div>
    </Layout>
  );
};

export default NotFound;
