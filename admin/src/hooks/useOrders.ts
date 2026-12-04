import { useState, useEffect, useCallback } from 'react';
import { supabase } from '../lib/supabase';
import { Order, OrderStatus } from '../types';
import { normalizeOrder } from '../lib/orders';

export type RealtimeStatus = 'connecting' | 'connected' | 'disconnected' | 'error';

export const useOrders = () => {
  const [orders, setOrders] = useState<Order[]>([]);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeStatus>('connecting');

  const fetchOrders = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const { data, error: fetchErr } = await supabase
        .from('orders')
        .select('*')
        .order('created_at', { ascending: false });

      if (fetchErr) {
        throw fetchErr;
      }

      setOrders(((data || []) as Order[]).map(normalizeOrder));
    } catch (err: any) {
      setError(err.message || 'Failed to load orders');
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchOrders();

    // Subscribe to real-time order updates if available
    const ordersChannel = supabase
      .channel('admin-orders-changes')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'orders' },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const incoming = normalizeOrder(payload.new as Order);
            setOrders((prev) =>
              prev.some((o) => o.id === incoming.id)
                ? prev.map((o) => (o.id === incoming.id ? incoming : o))
                : [incoming, ...prev]
            );
          } else if (payload.eventType === 'UPDATE') {
            const updated = normalizeOrder(payload.new as Order);
            setOrders((prev) =>
              prev.map((o) => (o.id === updated.id ? updated : o))
            );
          } else if (payload.eventType === 'DELETE') {
            setOrders((prev) => prev.filter((o) => o.id !== payload.old.id));
          }
        }
      )
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          setRealtimeStatus('connected');
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          setRealtimeStatus('error');
        } else if (status === 'CLOSED') {
          setRealtimeStatus('disconnected');
        }
      });

    return () => {
      supabase.removeChannel(ordersChannel);
    };
  }, [fetchOrders]);

  const updateOrderStatus = async (
    orderId: string,
    newStatus: OrderStatus
  ): Promise<{ success: boolean; error?: string }> => {
    try {
      const { data, error: updateErr } = await supabase
        .from('orders')
        .update({ status: newStatus })
        .eq('id', orderId)
        .select()
        .single();

      if (updateErr) {
        throw updateErr;
      }

      if (data) {
        const normalized = normalizeOrder(data as Order);
        setOrders((prev) =>
          prev.map((o) => (o.id === orderId ? normalized : o))
        );
      } else {
        await fetchOrders();
      }

      return { success: true };
    } catch (err: any) {
      return { success: false, error: err.message || 'Failed to update order status.' };
    }
  };

  return {
    orders,
    isLoading,
    error,
    realtimeStatus,
    refetch: fetchOrders,
    updateOrderStatus,
  };
};
