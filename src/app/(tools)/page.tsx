import { ToolGrid } from "@/components/tool/tool-grid";
import { brand } from "@/config/brand";

export default function DashboardPage() {
  return (
    <div className="mx-auto max-w-6xl">
      <header className="mb-8">
        <h1 className="text-3xl font-medium">Tools</h1>
        <span aria-hidden="true" className="mt-3 block h-px w-12 bg-brass" />
        <p className="mt-3 text-sm text-muted-foreground">{brand.tagline}</p>
      </header>
      <ToolGrid />
    </div>
  );
}
