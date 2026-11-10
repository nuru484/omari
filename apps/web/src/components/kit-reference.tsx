"use client";

import { MoreHorizontal, Plus } from "lucide-react";
import type { ReactNode } from "react";
import { toast } from "sonner";

import { ErrorState } from "@/components/error-state";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import {
  InputOTP,
  InputOTPGroup,
  InputOTPSlot,
} from "@/components/ui/input-otp";
import { Label } from "@/components/ui/label";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Progress } from "@/components/ui/progress";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";

const NETWORKS = [
  { value: "mtn", label: "MTN MoMo" },
  { value: "telecel", label: "Telecel Cash" },
  { value: "at", label: "AT Money" },
];

// The longest realistic names and the largest amounts, so a layout that
// breaks on real data breaks here first.
const SALES = [
  {
    code: "S-7Q4K-2M9X",
    customer: "Abena",
    amount: "GHS 12.50",
    status: "Paid",
  },
  {
    code: "S-8R2D-5N1W",
    customer:
      "Nana Akosua Oforiwaa-Boateng Memorial Provisions and Cold Store, Kejetia",
    amount: "GHS 1,250,000.00",
    status: "Waiting",
  },
  {
    code: "S-1T6F-9P3Z",
    customer: "Kwame",
    amount: "GHS 85.00",
    status: "Failed",
  },
] as const;

const STATUS_BADGE = {
  Paid: "success",
  Waiting: "warning",
  Failed: "destructive",
} as const;

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 border-t py-8">
      <h2 className="type-section-title">{title}</h2>
      {children}
    </section>
  );
}

export function KitReference() {
  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-6">
      <h1 className="type-page-title">Kit reference</h1>
      <p className="type-help mt-1">
        Every web component in Omari&apos;s tokens. Switch the theme in the top
        bar to check dark.
      </p>

      <Section title="Type">
        <p className="type-amount">GHS 1,250.50</p>
        <p className="type-page-title">Screen title</p>
        <p className="type-section-title">Section</p>
        <p className="type-body">
          Body text at 14 px. Plain words, short sentences.
        </p>
        <p className="type-help">Small and help text at 13 px.</p>
        <p className="type-identifier">S-7Q4K-2M9X</p>
      </Section>

      <Section title="Status">
        <div className="flex flex-wrap gap-2">
          <Badge variant="success">Paid</Badge>
          <Badge variant="warning">Waiting</Badge>
          <Badge variant="destructive">Failed</Badge>
          <Badge variant="paid">Paid out</Badge>
          <Badge variant="failed">Expired</Badge>
          <Badge variant="info">Recorded</Badge>
          <Badge variant="secondary">Draft</Badge>
          <Badge variant="outline">Not started</Badge>
        </div>
        <Alert variant="success">
          <AlertTitle>Confirmed</AlertTitle>
          <AlertDescription>
            The provider confirmed GHS 1,250.50 from 024 123 4567.
          </AlertDescription>
        </Alert>
        <Alert variant="warning">
          <AlertTitle>Checking</AlertTitle>
          <AlertDescription>
            We are asking the provider about this payment.
          </AlertDescription>
        </Alert>
        <Alert variant="destructive">
          <AlertTitle>Payment failed</AlertTitle>
          <AlertDescription>
            The customer did not approve it. Ask them to try again.
          </AlertDescription>
        </Alert>
      </Section>

      <Section title="Buttons">
        <div className="flex flex-wrap items-center gap-2">
          <Button>Save</Button>
          <Button variant="outline">Cancel</Button>
          <Button variant="ghost">Skip</Button>
          <Button variant="destructive">Remove staff</Button>
          <Button variant="destructive-outline">Revoke phone</Button>
          <Button variant="link">View sale</Button>
          <Button disabled>Saving</Button>
          <Button size="sm">
            <Plus aria-hidden data-icon="inline-start" />
            Add product
          </Button>
          <Button
            variant="outline"
            size="icon"
            aria-label="Actions"
            tooltip="Actions"
          >
            <MoreHorizontal aria-hidden />
          </Button>
        </div>
      </Section>

      <Section title="Fields">
        <div className="grid max-w-md gap-5">
          <Field>
            <FieldLabel htmlFor="kit-name">Business name</FieldLabel>
            <Input id="kit-name" placeholder="As on your registration" />
            <FieldDescription>
              Customers see this when they pay.
            </FieldDescription>
          </Field>
          <Field data-invalid>
            <FieldLabel htmlFor="kit-phone">Phone number</FieldLabel>
            <Input id="kit-phone" defaultValue="024 123" aria-invalid />
            <FieldError>Enter a 10-digit Ghana number.</FieldError>
          </Field>
          <Field>
            <FieldLabel htmlFor="kit-note">Note</FieldLabel>
            <Textarea id="kit-note" placeholder="Optional" />
          </Field>
          <Field>
            <FieldLabel>Network</FieldLabel>
            <Select defaultValue="mtn" items={NETWORKS}>
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent optionKind="fixed">
                {NETWORKS.map((network) => (
                  <SelectItem key={network.value} value={network.value}>
                    {network.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field>
            <FieldLabel>Code</FieldLabel>
            <InputOTP maxLength={6}>
              <InputOTPGroup>
                {[0, 1, 2, 3, 4, 5].map((index) => (
                  <InputOTPSlot key={index} index={index} />
                ))}
              </InputOTPGroup>
            </InputOTP>
          </Field>
          <div className="flex items-center gap-2">
            <Checkbox id="kit-sms" defaultChecked />
            <Label htmlFor="kit-sms">Send receipts by SMS</Label>
          </div>
          <RadioGroup defaultValue="cash">
            <div className="flex items-center gap-2">
              <RadioGroupItem id="kit-cash" value="cash" />
              <Label htmlFor="kit-cash">Cash</Label>
            </div>
            <div className="flex items-center gap-2">
              <RadioGroupItem id="kit-momo" value="momo" />
              <Label htmlFor="kit-momo">Mobile money</Label>
            </div>
          </RadioGroup>
          <div className="flex items-center gap-2">
            <Switch id="kit-low" defaultChecked />
            <Label htmlFor="kit-low">Warn on low stock</Label>
          </div>
        </div>
      </Section>

      <Section title="Table">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Sale</TableHead>
              <TableHead>Customer</TableHead>
              <TableHead className="text-right">Amount</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {SALES.map((sale) => (
              <TableRow key={sale.code}>
                <TableCell className="type-identifier">{sale.code}</TableCell>
                <TableCell className="max-w-[40%]">
                  <span
                    title={sale.customer}
                    className="line-clamp-1 min-w-0 whitespace-normal [overflow-wrap:anywhere]"
                  >
                    {sale.customer}
                  </span>
                </TableCell>
                <TableCell className="text-right whitespace-nowrap">
                  {sale.amount}
                </TableCell>
                <TableCell>
                  <Badge variant={STATUS_BADGE[sale.status]}>
                    {sale.status}
                  </Badge>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </Section>

      <Section title="Tabs, cards and loading">
        <Tabs defaultValue="today">
          <TabsList>
            <TabsTrigger value="today">Today</TabsTrigger>
            <TabsTrigger value="week">This week</TabsTrigger>
          </TabsList>
          <TabsContent value="today">
            <Card className="max-w-sm">
              <CardHeader>
                <CardTitle>Sales today</CardTitle>
                <CardDescription>9 Nov 2026</CardDescription>
              </CardHeader>
              <CardContent>
                <p className="type-amount">GHS 4,310.00</p>
              </CardContent>
            </Card>
          </TabsContent>
          <TabsContent value="week">
            <div className="flex max-w-sm flex-col gap-2">
              <Skeleton className="h-6 w-1/2" />
              <Skeleton className="h-10 w-3/4" />
            </div>
          </TabsContent>
        </Tabs>
        <Progress value={60} className="max-w-sm" aria-label="Import" />
      </Section>

      <Section title="Overlays">
        <div className="flex flex-wrap gap-2">
          <Dialog>
            <DialogTrigger render={<Button variant="outline" />}>
              Dialog
            </DialogTrigger>
            <DialogContent>
              <DialogHeader>
                <DialogTitle>Refund GHS 85.00 to Kwame?</DialogTitle>
                <DialogDescription>
                  The money goes back to 024 123 4567. This cannot be undone.
                </DialogDescription>
              </DialogHeader>
              <DialogFooter>
                <DialogClose render={<Button variant="outline" />}>
                  Cancel
                </DialogClose>
                <DialogClose render={<Button variant="destructive" />}>
                  Refund
                </DialogClose>
              </DialogFooter>
            </DialogContent>
          </Dialog>
          <Sheet>
            <SheetTrigger render={<Button variant="outline" />}>
              Sheet
            </SheetTrigger>
            <SheetContent>
              <SheetHeader>
                <SheetTitle>Filters</SheetTitle>
                <SheetDescription>Narrow the sales list.</SheetDescription>
              </SheetHeader>
            </SheetContent>
          </Sheet>
          <DropdownMenu>
            <DropdownMenuTrigger render={<Button variant="outline" />}>
              Menu
            </DropdownMenuTrigger>
            <DropdownMenuContent>
              <DropdownMenuItem>Edit</DropdownMenuItem>
              <DropdownMenuItem>Export</DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive">Archive</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
          <Popover>
            <PopoverTrigger render={<Button variant="outline" />}>
              Popover
            </PopoverTrigger>
            <PopoverContent>
              <PopoverTitle>Checking</PopoverTitle>
              <PopoverDescription>
                We ask the provider every 30 seconds.
              </PopoverDescription>
            </PopoverContent>
          </Popover>
          <Button
            variant="outline"
            onClick={() => toast.success("Product saved")}
          >
            Toast
          </Button>
        </div>
        <Calendar mode="single" className="w-fit rounded-surface border" />
      </Section>

      <Section title="Error pages">
        <div className="grid gap-4 md:grid-cols-2">
          {[
            {
              code: "403",
              title: "This is not open to you",
              description:
                "Your role does not include this. Ask the business owner.",
            },
            {
              code: "404",
              title: "We could not find that page",
              description:
                "Check the address. If someone sent you this link, ask them for it again.",
            },
            {
              code: "500",
              title: "Something went wrong",
              description:
                "This page could not be shown. Try again. If it keeps happening, quote the reference to Omari support.",
              reference: "req_01JD3K4M5N6P7Q8R9S",
            },
            {
              code: "Maintenance",
              title: "Omari is being updated",
              description:
                "This takes a few minutes. Cash sales on the app keep working and sync when we are back.",
            },
          ].map((page) => (
            <div key={page.code} className="rounded-surface border bg-card">
              <ErrorState {...page} className="py-8" />
            </div>
          ))}
        </div>
      </Section>
    </main>
  );
}
