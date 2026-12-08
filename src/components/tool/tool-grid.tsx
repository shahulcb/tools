"use client";

import { motion } from "framer-motion";
import { ArrowUpRight } from "lucide-react";
import Link from "next/link";
import { categories, toolHref, toolsInCategory } from "@/config/tools";

export function ToolGrid() {
  return (
    <div className="flex flex-col gap-10">
      {categories.map((category, groupIndex) => (
        <section key={category.id} aria-labelledby={`group-${category.id}`}>
          <h2 id={`group-${category.id}`} className="mb-3 text-xs font-semibold uppercase tracking-[0.14em] text-muted-foreground">
            {category.label}
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {toolsInCategory(category.id).map((tool, index) => {
              const Icon = tool.icon;
              return (
                <motion.li
                  key={tool.slug}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.24, delay: groupIndex * 0.05 + index * 0.03, ease: "easeOut" }}
                >
                  <Link
                    href={toolHref(tool)}
                    className="group flex h-full items-start gap-3.5 rounded-xl border border-border bg-surface p-4 shadow-card transition-[border-color,box-shadow,transform] hover:-translate-y-px hover:border-accent-strong/50 hover:shadow-md motion-reduce:hover:translate-y-0"
                  >
                    <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-strong">
                      <Icon className="size-[18px]" aria-hidden="true" />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-1 text-sm font-medium">
                        {tool.name}
                        <ArrowUpRight
                          className="size-3.5 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
                          aria-hidden="true"
                        />
                      </span>
                      <span className="mt-1 block text-sm leading-snug text-muted-foreground">{tool.description}</span>
                    </span>
                  </Link>
                </motion.li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}
