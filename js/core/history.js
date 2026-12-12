export class HistoryManager {
  constructor(maxSteps = 30) {
    this.maxSteps = maxSteps;
    this.stack = [];
    this.index = -1;
  }

  reset(initialGrid) {
    this.stack = [initialGrid.slice()];
    this.index = 0;
  }

  push(grid) {
    if (!grid) return;
    // Descarta rama de redo si el usuario edita tras deshacer
    if (this.index < this.stack.length - 1) {
      this.stack = this.stack.slice(0, this.index + 1);
    }
    this.stack.push(grid.slice());
    if (this.stack.length > this.maxSteps) {
      this.stack.shift();
    } else {
      this.index++;
    }
  }

  canUndo() {
    return this.index > 0;
  }

  canRedo() {
    return this.index >= 0 && this.index < this.stack.length - 1;
  }

  undo() {
    if (!this.canUndo()) return null;
    this.index--;
    return this.stack[this.index].slice();
  }

  redo() {
    if (!this.canRedo()) return null;
    this.index++;
    return this.stack[this.index].slice();
  }
}

export const editorHistory = new HistoryManager(35);