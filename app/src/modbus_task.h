/* SPDX-License-Identifier: Apache-2.0 */
/*
 * Modbus-TCP-Server "wie wallbe/Compleo" (Soll-Spezifikation 12.8, F41). Laeuft nur,
 * solange der Systemparameter modbus_enable gesetzt ist (wirkt sofort).
 */
#ifndef WALLFREE_APP_MODBUS_TASK_H_
#define WALLFREE_APP_MODBUS_TASK_H_

#include <stdbool.h>
#include <stdint.h>

struct modbus_status {
	bool listening;
	uint8_t clients;
	uint32_t requests;
	uint32_t writes;
	uint32_t exceptions;
	uint32_t disconnects;
	uint32_t rejected; /**< abgewiesen, weil alle Plaetze belegt */
};

/** Thread starten; @p port 502 bzw. in der Simulation einstellbar */
void modbus_task_start(uint16_t port);

void modbus_task_status(struct modbus_status *out);

#endif
