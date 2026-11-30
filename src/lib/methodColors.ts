export function getMethodTextColor(method: string): string {
  switch (method.toUpperCase()) {
    case "GET":
      return "text-emerald-400";
    case "POST":
      return "text-amber-400";
    case "PUT":
      return "text-sky-400";
    case "PATCH":
      return "text-violet-400";
    case "DELETE":
      return "text-rose-400";
    default:
      return "text-zinc-300";
  }
}

export function getMethodBadgeClasses(method: string): string {
  switch (method.toUpperCase()) {
    case "GET":
      return "text-emerald-400 bg-emerald-500/10 border-emerald-500/20";
    case "POST":
      return "text-amber-400 bg-amber-500/10 border-amber-500/20";
    case "PUT":
      return "text-sky-400 bg-sky-500/10 border-sky-500/20";
    case "PATCH":
      return "text-violet-400 bg-violet-500/10 border-violet-500/20";
    case "DELETE":
      return "text-rose-400 bg-rose-500/10 border-rose-500/20";
    default:
      return "text-zinc-300 bg-zinc-500/10 border-zinc-500/20";
  }
}
