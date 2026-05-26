import { Router } from "express";
import { db } from "@workspace/db";
import { tasksTable } from "@workspace/db";
import { eq, and, lt, sql } from "drizzle-orm";
import {
  ListTasksQueryParams,
  GetTaskParams,
  UpdateTaskParams,
  DeleteTaskParams,
  CompleteTaskParams,
  CreateTaskBody,
  UpdateTaskBody,
} from "@workspace/api-zod";

const router = Router();

router.get("/tasks", async (req, res) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const parseResult = ListTasksQueryParams.safeParse(req.query);
  if (!parseResult.success) {
    res.status(400).json({ error: "Invalid query params" });
    return;
  }

  const { status, priority } = parseResult.data;
  const userId = req.user.id;

  const conditions = [eq(tasksTable.userId, userId)];
  if (status) conditions.push(eq(tasksTable.status, status));
  if (priority) conditions.push(eq(tasksTable.priority, priority));

  const tasks = await db
    .select()
    .from(tasksTable)
    .where(and(...conditions))
    .orderBy(tasksTable.createdAt);

  res.json(tasks);
});

router.post("/tasks", async (req, res) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const parseResult = CreateTaskBody.safeParse(req.body);
  if (!parseResult.success) {
    res.status(400).json({ error: "Invalid input" });
    return;
  }

  const userId = req.user.id;
  const { title, description, status, priority, dueDate } = parseResult.data;

  const [task] = await db
    .insert(tasksTable)
    .values({
      userId,
      title,
      description: description ?? null,
      status: (status ?? "todo") as "todo" | "in_progress" | "done",
      priority: (priority ?? "medium") as "low" | "medium" | "high",
      dueDate: dueDate ?? null,
    })
    .returning();

  res.status(201).json(task);
});

router.get("/tasks/stats", async (req, res) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const userId = req.user.id;
  const now = new Date().toISOString().split("T")[0];

  const tasks = await db
    .select()
    .from(tasksTable)
    .where(eq(tasksTable.userId, userId));

  const total = tasks.length;
  const todo = tasks.filter((t) => t.status === "todo").length;
  const inProgress = tasks.filter((t) => t.status === "in_progress").length;
  const done = tasks.filter((t) => t.status === "done").length;
  const overdue = tasks.filter(
    (t) => t.dueDate && t.dueDate < now && t.status !== "done",
  ).length;
  const highPriority = tasks.filter(
    (t) => t.priority === "high" && t.status !== "done",
  ).length;

  res.json({ total, todo, inProgress, done, overdue, highPriority });
});

router.get("/tasks/:id", async (req, res) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const parseResult = GetTaskParams.safeParse({ id: Number(req.params.id) });
  if (!parseResult.success) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }

  const task = await db
    .select()
    .from(tasksTable)
    .where(
      and(
        eq(tasksTable.id, parseResult.data.id),
        eq(tasksTable.userId, req.user.id),
      ),
    )
    .then((rows) => rows[0] ?? null);

  if (!task) {
    res.status(404).json({ error: "Not found" });
    return;
  }

  res.json(task);
});

router.patch("/tasks/:id", async (req, res) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const paramsResult = UpdateTaskParams.safeParse({
    id: Number(req.params.id),
  });
  if (!paramsResult.success) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }

  const bodyResult = UpdateTaskBody.safeParse(req.body);
  if (!bodyResult.success) {
    res.status(400).json({ error: "Invalid input" });
    return;
  }

  const existing = await db
    .select()
    .from(tasksTable)
    .where(
      and(
        eq(tasksTable.id, paramsResult.data.id),
        eq(tasksTable.userId, req.user.id),
      ),
    )
    .then((rows) => rows[0] ?? null);

  if (!existing) {
    res.status(404).json({ error: "Not found" });
    return;
  }

  const updates: Record<string, unknown> = {
    ...bodyResult.data,
    updatedAt: new Date(),
  };

  const [task] = await db
    .update(tasksTable)
    .set(updates)
    .where(eq(tasksTable.id, paramsResult.data.id))
    .returning();

  res.json(task);
});

router.delete("/tasks/:id", async (req, res) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const parseResult = DeleteTaskParams.safeParse({
    id: Number(req.params.id),
  });
  if (!parseResult.success) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }

  const existing = await db
    .select()
    .from(tasksTable)
    .where(
      and(
        eq(tasksTable.id, parseResult.data.id),
        eq(tasksTable.userId, req.user.id),
      ),
    )
    .then((rows) => rows[0] ?? null);

  if (!existing) {
    res.status(404).json({ error: "Not found" });
    return;
  }

  await db
    .delete(tasksTable)
    .where(eq(tasksTable.id, parseResult.data.id));

  res.status(204).send();
});

router.patch("/tasks/:id/complete", async (req, res) => {
  if (!req.isAuthenticated()) {
    res.status(401).json({ error: "Unauthorized" });
    return;
  }

  const parseResult = CompleteTaskParams.safeParse({
    id: Number(req.params.id),
  });
  if (!parseResult.success) {
    res.status(400).json({ error: "Invalid id" });
    return;
  }

  const existing = await db
    .select()
    .from(tasksTable)
    .where(
      and(
        eq(tasksTable.id, parseResult.data.id),
        eq(tasksTable.userId, req.user.id),
      ),
    )
    .then((rows) => rows[0] ?? null);

  if (!existing) {
    res.status(404).json({ error: "Not found" });
    return;
  }

  const newStatus = existing.status === "done" ? "todo" : "done";

  const [task] = await db
    .update(tasksTable)
    .set({ status: newStatus, updatedAt: new Date() })
    .where(eq(tasksTable.id, parseResult.data.id))
    .returning();

  res.json(task);
});

export default router;
