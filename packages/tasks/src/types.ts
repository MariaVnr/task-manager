export type TaskStatus = 'todo' | 'in_progress' | 'done';
export type TaskPriority = 'low' | 'medium' | 'high';

export interface Task {
  id: number;
  userId: number;
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  deadline: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface NewTask {
  title: string;
  description: string | null;
  priority?: TaskPriority;
  deadline: Date | null;
}

export interface TaskChanges {
  title?: string;
  description?: string;
  priority?: TaskPriority;
  deadline?: Date;
}

export interface TaskFilter {
  q?: string;
  status?: TaskStatus;
  priority?: TaskPriority;
  dueBefore?: Date;
  limit?: number;
  offset?: number;
}

export interface TasksRepository {
  insert(userId: number, task: NewTask): Promise<Task>;
  list(userId: number, filter: TaskFilter): Promise<Task[]>;
  findById(userId: number, id: number): Promise<Task | null>;
  update(userId: number, id: number, changes: TaskChanges): Promise<Task | null>;
  updateStatus(userId: number, id: number, status: TaskStatus): Promise<Task | null>;
  remove(userId: number, id: number): Promise<boolean>;
}

export interface TasksDependencies {
  tasksRepo: TasksRepository;
  currentUserId: () => number;
  now?: () => Date;
}

export interface TasksService {
  create(input: unknown): Promise<Task>;
  list(query: unknown): Promise<Task[]>;
  get(id: unknown): Promise<Task>;
  update(id: unknown, patch: unknown): Promise<Task>;
  setStatus(id: unknown, status: unknown): Promise<Task>;
  remove(id: unknown): Promise<void>;
}
