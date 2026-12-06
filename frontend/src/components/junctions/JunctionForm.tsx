import { zodResolver } from '@hookform/resolvers/zod';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { useFieldArray, useForm } from 'react-hook-form';
import { toast } from 'sonner';
import { z } from 'zod';
import { ErrorAlert } from '@/components/shared/ErrorAlert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form';
import { Input } from '@/components/ui/input';
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet';
import { useCreateJunction } from '@/hooks/useJunctions';
import { ApiError } from '@/services/http';
import { Direction } from '@/types/api';

const ALL_DIRECTIONS: Direction[] = ['NORTH', 'SOUTH', 'EAST', 'WEST'];

const formSchema = z
  .object({
    id: z
      .string()
      .trim()
      .min(1, 'Junction ID is required')
      .max(32)
      .regex(/^[A-Za-z0-9_-]+$/, 'Only letters, numbers, _ and - allowed'),
    name: z.string().trim().min(1, 'Name is required').max(100),
    yellow_s: z.coerce.number().int().min(5, 'Minimum 5s yellow clearance').max(30),
    all_red_s: z.coerce.number().int().min(2, 'Minimum 2s all-red clearance').max(20),
    phases: z
      .array(
        z.object({
          id: z.string().trim().min(1, 'Phase ID required').max(32),
          directions: z.array(z.enum(['NORTH', 'SOUTH', 'EAST', 'WEST'])).min(1, 'Select ≥1 direction'),
        }),
      )
      .min(2, 'At least 2 phases required'),
  })
  .superRefine((data, ctx) => {
    const seenDirs = new Set<string>();
    const seenIds = new Set<string>();
    data.phases.forEach((p, idx) => {
      if (seenIds.has(p.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['phases', idx, 'id'],
          message: `Duplicate phase id: ${p.id}`,
        });
      }
      seenIds.add(p.id);
      p.directions.forEach((d) => {
        if (seenDirs.has(d)) {
          ctx.addIssue({
            code: 'custom',
            path: ['phases', idx, 'directions'],
            message: `${d} is assigned to multiple phases`,
          });
        }
        seenDirs.add(d);
      });
    });
  });

type FormValues = z.infer<typeof formSchema>;

export function JunctionFormSheet({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const createMutation = useCreateJunction();

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      id: '',
      name: '',
      yellow_s: 5,
      all_red_s: 2,
      phases: [
        { id: 'NS', directions: ['NORTH', 'SOUTH'] },
        { id: 'EW', directions: ['EAST', 'WEST'] },
      ],
    },
  });

  const { fields, append, remove } = useFieldArray({
    control: form.control,
    name: 'phases',
  });

  const onSubmit = async (values: FormValues) => {
    try {
      const res = await createMutation.mutateAsync({
        id: values.id,
        name: values.name,
        phases: values.phases,
        timings: {
          yellow_s: values.yellow_s,
          all_red_s: values.all_red_s,
        },
      });
      toast.success(`Junction ${res.config.id} created`);
      form.reset();
      onOpenChange(false);
    } catch (err) {
      if (err instanceof ApiError) {
        if (err.code === 'JUNCTION_EXISTS') {
          form.setError('id', { message: err.message });
        } else if (err.issues) {
          err.issues.forEach((issue) => {
            const firstPath = issue.path?.[0];
            if (firstPath === 'id' || firstPath === 'name') {
              form.setError(firstPath, { message: issue.message ?? err.message });
            }
          });
        }
      }
    }
  };

  const serverError =
    createMutation.error instanceof ApiError ? createMutation.error : null;

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent>
        <SheetHeader>
          <SheetTitle>Create New Junction</SheetTitle>
          <SheetDescription>
            Configure mutually conflicting signal phases. Safety floors enforce ≥5s yellow and ≥2s all-red.
          </SheetDescription>
        </SheetHeader>

        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="mt-4 space-y-4">
            {serverError && (
              <ErrorAlert
                title="Creation Failed"
                code={serverError.code}
                message={serverError.message}
              />
            )}

            <div className="grid grid-cols-2 gap-3">
              <FormField
                control={form.control}
                name="id"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Junction ID</FormLabel>
                    <FormControl>
                      <Input {...field} placeholder="B" className="font-mono-num" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="name"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Display Name</FormLabel>
                    <FormControl>
                      <Input {...field} placeholder="Junction B" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <FormField
                control={form.control}
                name="yellow_s"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>Yellow (s, ≥5)</FormLabel>
                    <FormControl>
                      <Input type="number" min={5} max={30} {...field} className="font-mono-num" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />

              <FormField
                control={form.control}
                name="all_red_s"
                render={({ field }) => (
                  <FormItem>
                    <FormLabel>All-Red (s, ≥2)</FormLabel>
                    <FormControl>
                      <Input type="number" min={2} max={20} {...field} className="font-mono-num" />
                    </FormControl>
                    <FormMessage />
                  </FormItem>
                )}
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <FormLabel>Phases (min 2)</FormLabel>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => append({ id: `P${fields.length + 1}`, directions: [] })}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Phase
                </Button>
              </div>

              {fields.map((phaseField, idx) => (
                <div
                  key={phaseField.id}
                  className="rounded-md border border-border bg-secondary/30 p-3 space-y-2.5"
                >
                  <div className="flex items-center gap-2">
                    <FormField
                      control={form.control}
                      name={`phases.${idx}.id`}
                      render={({ field }) => (
                        <FormItem className="flex-1">
                          <FormControl>
                            <Input {...field} placeholder="Phase ID" className="h-7 font-mono-num text-xs" />
                          </FormControl>
                          <FormMessage />
                        </FormItem>
                      )}
                    />
                    {fields.length > 2 && (
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        onClick={() => remove(idx)}
                        aria-label="Remove phase"
                      >
                        <Trash2 className="h-3.5 w-3.5 text-destructive" />
                      </Button>
                    )}
                  </div>

                  <FormField
                    control={form.control}
                    name={`phases.${idx}.directions`}
                    render={({ field }) => (
                      <FormItem>
                        <div className="grid grid-cols-2 gap-2">
                          {ALL_DIRECTIONS.map((dir) => {
                            const checked = field.value.includes(dir);
                            return (
                              <label
                                key={dir}
                                className="flex items-center gap-2 text-xs font-mono-num cursor-pointer"
                              >
                                <Checkbox
                                  checked={checked}
                                  onCheckedChange={(next) => {
                                    if (next) {
                                      field.onChange([...field.value, dir]);
                                    } else {
                                      field.onChange(field.value.filter((d) => d !== dir));
                                    }
                                  }}
                                />
                                <span>{dir}</span>
                              </label>
                            );
                          })}
                        </div>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
              ))}
            </div>

            <div className="pt-2 flex justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => onOpenChange(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={createMutation.isPending}>
                {createMutation.isPending && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                )}
                Create Junction
              </Button>
            </div>
          </form>
        </Form>
      </SheetContent>
    </Sheet>
  );
}
